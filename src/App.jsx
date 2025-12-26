import React, { useState, useEffect, useRef } from 'react';
import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  onAuthStateChanged, 
  signOut,
  signInWithCustomToken
} from 'firebase/auth';
import { 
  getFirestore, 
  doc, 
  setDoc, 
  getDoc, 
  collection, 
  onSnapshot, 
  addDoc, 
  serverTimestamp, 
  arrayUnion,
  deleteDoc,
  updateDoc,
  query,
  where,
  limit
} from 'firebase/firestore';
import { 
  MessageSquare, 
  LogOut, 
  UserPlus, 
  Send, 
  User, 
  Copy, 
  CheckCircle2,
  X,
  Mail,
  Lock,
  UserCircle,
  AlertCircle,
  Image as ImageIcon,
  Paperclip,
  Phone,
  PhoneOff,
  Mic, 
  MicOff,
  Download,
  FileText,
  Video,
  VideoOff,
  Smile,
  Bell,
  Check
} from 'lucide-react';

// --- Firebase Configuration ---
const firebaseConfig = {
  apiKey: "AIzaSyAAi4ZMaYrs0skxk17q2nJnPONSOXNxtBg",
  authDomain: "chating-app-8e76d.firebaseapp.com",
  projectId: "chating-app-8e76d",
  storageBucket: "chating-app-8e76d.firebasestorage.app",
  messagingSenderId: "191947733126",
  appId: "1:191947733126:web:eabb0ee1808831eec7f907",
  measurementId: "G-8FR7YW1FN9"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const appId = typeof __app_id !== 'undefined' ? __app_id : 'chating-app-8e76d';
const EMOJI_LIST = ['❤️', '👍', '😂', '😮', '😢', '🙏'];

const App = () => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeChat, setActiveChat] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [messages, setMessages] = useState([]);
  const [unreadCounts, setUnreadCounts] = useState({});
  const [newMessage, setNewMessage] = useState("");
  const [showAddContact, setShowAddContact] = useState(false);
  const [searchId, setSearchId] = useState("");
  const [copySuccess, setCopySuccess] = useState(false);
  const [error, setError] = useState(null);
  
  // Auth Form State
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  // Calling State
  const [callStatus, setCallStatus] = useState('idle'); // idle, calling, incoming, active
  const [callType, setCallType] = useState('audio'); 
  const [callData, setCallData] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  
  // Notification State
  const [notification, setNotification] = useState(null);

  const pc = useRef(null);
  const localVideoRef = useRef();
  const remoteVideoRef = useRef();
  const remoteAudioRef = useRef();
  const scrollRef = useRef();
  const fileInputRef = useRef();

  // 1. Authentication Lifecycle
  useEffect(() => {
    const initAuth = async () => {
      if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
        try { await signInWithCustomToken(auth, __initial_auth_token); } catch (e) {}
      }
    };
    initAuth();
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
      if (u) syncUserProfile(u);
    });
    return () => unsubscribe();
  }, []);

  // 2. Sync User Profile
  const syncUserProfile = async (u, name) => {
    if (!u) return;
    try {
      const userRef = doc(db, 'artifacts', appId, 'public', 'data', 'users', u.uid);
      const userSnap = await getDoc(userRef);
      const currentData = userSnap.exists() ? userSnap.data() : {};
      await setDoc(userRef, {
        displayName: name || currentData.displayName || u.displayName || u.email?.split('@')[0] || "User",
        email: u.email,
        photoURL: currentData.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${u.uid}`,
        uid: u.uid,
        lastSeen: serverTimestamp()
      }, { merge: true });
    } catch (err) {}
  };

  // 3. Listen for Contacts and calculate unread counts for each
  useEffect(() => {
    if (!user) { setContacts([]); return; }
    const contactRef = doc(db, 'artifacts', appId, 'users', user.uid, 'settings', 'contacts');
    
    const unsubscribe = onSnapshot(contactRef, async (docSnap) => {
      if (docSnap.exists()) {
        const contactIds = docSnap.data().uids || [];
        const contactDetails = [];
        for (const id of contactIds) {
          const uRef = doc(db, 'artifacts', appId, 'public', 'data', 'users', id);
          const uSnap = await getDoc(uRef);
          if (uSnap.exists()) contactDetails.push(uSnap.data());
        }
        setContacts(contactDetails);
      }
    });
    return () => unsubscribe();
  }, [user]);

  // Global Listener for unread messages (triggers notifications and sidebar dots)
  useEffect(() => {
    if (!user || contacts.length === 0) return;

    const unsubscribes = contacts.map(contact => {
      const chatId = [user.uid, contact.uid].sort().join('_');
      const msgCol = collection(db, 'artifacts', appId, 'public', 'data', 'chats', chatId, 'messages');
      
      return onSnapshot(msgCol, (snapshot) => {
        const unreads = snapshot.docs.filter(d => d.data().senderId !== user.uid && !d.data().read).length;
        setUnreadCounts(prev => ({ ...prev, [contact.uid]: unreads }));

        // Notification logic: if new message and NOT the active chat
        snapshot.docChanges().forEach(change => {
          if (change.type === 'added') {
            const data = change.doc.data();
            if (data.senderId === contact.uid && !data.read && activeChat?.uid !== contact.uid) {
              setNotification({
                sender: contact.displayName,
                text: data.text || 'Sent an attachment',
                photo: contact.photoURL
              });
              setTimeout(() => setNotification(null), 4000);
            }
          }
        });
      });
    });

    return () => unsubscribes.forEach(unsub => unsub());
  }, [user, contacts, activeChat]);

  // 4. Active Chat Message Listener & "Mark as Read"
  useEffect(() => {
    if (!user || !activeChat) { setMessages([]); return; }
    const chatId = [user.uid, activeChat.uid].sort().join('_');
    const msgCol = collection(db, 'artifacts', appId, 'public', 'data', 'chats', chatId, 'messages');
    
    const unsubscribe = onSnapshot(msgCol, (snapshot) => {
      const msgs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))
        .sort((a, b) => (a.timestamp?.seconds || 0) - (b.timestamp?.seconds || 0));
      setMessages(msgs);

      // Mark all incoming as read
      snapshot.docs.forEach(async (d) => {
        const data = d.data();
        if (data.senderId !== user.uid && !data.read) {
          await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'chats', chatId, 'messages', d.id), { read: true });
        }
      });
    });
    return () => unsubscribe();
  }, [user, activeChat]);

  // 5. Calling Listener
  useEffect(() => {
    if (!user) return;
    const callsCol = collection(db, 'artifacts', appId, 'public', 'data', 'calls');
    const unsubscribe = onSnapshot(callsCol, (snapshot) => {
      snapshot.docChanges().forEach(async (change) => {
        const data = change.doc.data();
        if (change.type === 'added' && data.receiverId === user.uid && data.status === 'pending') {
          setCallStatus('incoming');
          setCallType(data.type || 'audio');
          setCallData({ ...data, id: change.doc.id });
        }
        if (change.type === 'modified' && data.callerId === user.uid && data.status === 'accepted') {
          if (data.answer && pc.current && pc.current.signalingState !== 'stable') {
            await pc.current.setRemoteDescription(new RTCSessionDescription(data.answer));
            setCallStatus('active');
          }
        }
        if (change.type === 'removed') {
          if (callData?.id === change.doc.id) endCallLocally();
        }
      });
    });
    return () => unsubscribe();
  }, [user, callData]);

  useEffect(() => {
    if (localStream && localVideoRef.current) localVideoRef.current.srcObject = localStream;
    if (remoteStream) {
      if (callType === 'video' && remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream;
      if (remoteAudioRef.current) remoteAudioRef.current.srcObject = remoteStream;
    }
  }, [localStream, remoteStream, callType]);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // --- Handlers ---

  const handleAuth = async (e) => {
    e.preventDefault();
    setError(null);
    setAuthLoading(true);
    try {
      if (isLogin) {
        await signInWithEmailAndPassword(auth, email, password);
      } else {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        await syncUserProfile(cred.user, displayName);
      }
    } catch (err) { setError(err.message.replace("Firebase: ", "")); } finally { setAuthLoading(false); }
  };

  const handleLogout = () => { setActiveChat(null); signOut(auth); };

  const addContact = async () => {
    if (!searchId || !user) return;
    const cleanId = searchId.trim();
    if (cleanId === user.uid) { setError("You cannot add yourself."); return; }
    try {
      const targetUserRef = doc(db, 'artifacts', appId, 'public', 'data', 'users', cleanId);
      const targetSnap = await getDoc(targetUserRef);
      if (!targetSnap.exists()) { setError("User ID not found."); return; }
      const myContactsRef = doc(db, 'artifacts', appId, 'users', user.uid, 'settings', 'contacts');
      await setDoc(myContactsRef, { uids: arrayUnion(cleanId) }, { merge: true });
      setShowAddContact(false); setSearchId("");
    } catch (err) { setError("Failed to add friend."); }
  };

  const sendMessage = async (e, fileData = null) => {
    if (e) e.preventDefault();
    if (!newMessage.trim() && !fileData) return;
    if (!activeChat || !user) return;

    const chatId = [user.uid, activeChat.uid].sort().join('_');
    const msgCollection = collection(db, 'artifacts', appId, 'public', 'data', 'chats', chatId, 'messages');

    try {
      await addDoc(msgCollection, {
        text: newMessage,
        senderId: user.uid,
        timestamp: serverTimestamp(),
        attachment: fileData,
        read: false,
        reactions: {}
      });
      setNewMessage("");
    } catch (err) {}
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 1024 * 1024) { setError("Max 1MB allowed."); return; }
    const reader = new FileReader();
    reader.onload = (event) => {
      const fileData = { name: file.name, type: file.type, data: event.target.result };
      sendMessage(null, fileData);
    };
    reader.readAsDataURL(file);
    e.target.value = null;
  };

  const reactToMessage = async (msgId, emoji) => {
    if (!activeChat || !user) return;
    const chatId = [user.uid, activeChat.uid].sort().join('_');
    const msgRef = doc(db, 'artifacts', appId, 'public', 'data', 'chats', chatId, 'messages', msgId);
    await updateDoc(msgRef, { [`reactions.${user.uid}`]: emoji });
  };

  const copyIdToClipboard = (text) => {
    try {
      const textArea = document.createElement("textarea");
      textArea.value = text;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    } catch (err) {
      console.error("Copy failed", err);
    }
  };

  // --- Calling (Robust WebRTC) ---

  const setupWebRTC = async (type, callId) => {
    const configuration = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
    pc.current = new RTCPeerConnection(configuration);
    
    pc.current.onicecandidate = (event) => {
      if (event.candidate) {
        const candidateCol = collection(db, 'artifacts', appId, 'public', 'data', 'calls', callId, 'candidates');
        addDoc(candidateCol, { ...event.candidate.toJSON(), sender: user.uid });
      }
    };

    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: type === 'video' });
    stream.getTracks().forEach(track => pc.current.addTrack(track, stream));
    setLocalStream(stream);
    pc.current.ontrack = (event) => setRemoteStream(event.streams[0]);

    // ICE Candidate Listener (Crucial for connectivity)
    const candidateCol = collection(db, 'artifacts', appId, 'public', 'data', 'calls', callId, 'candidates');
    onSnapshot(candidateCol, (snapshot) => {
      snapshot.docChanges().forEach(async (change) => {
        if (change.type === 'added') {
          const data = change.doc.data();
          if (data.sender !== user.uid && pc.current.remoteDescription) {
            await pc.current.addIceCandidate(new RTCIceCandidate(data)).catch(() => {});
          }
        }
      });
    });

    return stream;
  };

  const startCall = async (type) => {
    if (!activeChat) return;
    setCallStatus('calling');
    setCallType(type);
    try {
      const callDocRef = await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'calls'), {
        callerId: user.uid,
        callerName: user.displayName || user.email.split('@')[0],
        receiverId: activeChat.uid,
        status: 'pending',
        type: type,
        timestamp: serverTimestamp()
      });
      await setupWebRTC(type, callDocRef.id);
      const offer = await pc.current.createOffer();
      await pc.current.setLocalDescription(offer);
      await updateDoc(callDocRef, { offer: { sdp: offer.sdp, type: offer.type } });
      setCallData({ id: callDocRef.id, receiverId: activeChat.uid });
    } catch (err) { endCallLocally(); }
  };

  const acceptCall = async () => {
    if (!callData) return;
    try {
      await setupWebRTC(callType, callData.id);
      await pc.current.setRemoteDescription(new RTCSessionDescription(callData.offer));
      const answer = await pc.current.createAnswer();
      await pc.current.setLocalDescription(answer);
      await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'calls', callData.id), {
        status: 'accepted',
        answer: { sdp: answer.sdp, type: answer.type }
      });
      setCallStatus('active');
    } catch (err) { endCallLocally(); }
  };

  const endCall = async () => {
    if (callData?.id) await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'calls', callData.id)).catch(() => {});
    endCallLocally();
  };

  const endCallLocally = () => {
    if (localStream) localStream.getTracks().forEach(track => track.stop());
    if (pc.current) pc.current.close();
    setCallStatus('idle'); setLocalStream(null); setRemoteStream(null); setCallData(null);
  };

  if (loading) return <div className="flex h-screen items-center justify-center bg-slate-50"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-emerald-600"></div></div>;

  if (!user) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl p-8 space-y-6">
          <div className="text-center">
            <div className="inline-flex p-4 bg-emerald-100 rounded-2xl text-emerald-600 mb-4"><MessageSquare size={40} /></div>
            <h1 className="text-2xl font-bold text-slate-800">{isLogin ? 'Welcome Back' : 'Create Account'}</h1>
          </div>
          <form onSubmit={handleAuth} className="space-y-4">
            {!isLogin && (
              <div className="space-y-1"><label className="text-xs font-bold text-slate-600 ml-1 uppercase">Name</label><div className="relative"><UserCircle className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} /><input required type="text" placeholder="Your name" className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none text-sm" value={displayName} onChange={(e) => setDisplayName(e.target.value)} /></div></div>
            )}
            <div className="space-y-1"><label className="text-xs font-bold text-slate-600 ml-1 uppercase">Email</label><div className="relative"><Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} /><input required type="email" placeholder="email@test.com" className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none text-sm" value={email} onChange={(e) => setEmail(e.target.value)} /></div></div>
            <div className="space-y-1"><label className="text-xs font-bold text-slate-600 ml-1 uppercase">Password</label><div className="relative"><Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} /><input required type="password" placeholder="••••••••" className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none text-sm" value={password} onChange={(e) => setPassword(e.target.value)} /></div></div>
            {error && <div className="text-red-600 text-xs font-bold bg-red-50 p-3 rounded-lg flex items-center gap-2"><AlertCircle size={14} />{error}</div>}
            <button disabled={authLoading} type="submit" className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white font-bold py-3.5 rounded-xl transition-all shadow-md active:scale-95">{authLoading ? 'Wait...' : (isLogin ? 'Log In' : 'Sign Up')}</button>
          </form>
          <div className="text-center pt-2"><button onClick={() => { setIsLogin(!isLogin); setError(null); }} className="text-emerald-600 text-sm font-bold hover:underline">{isLogin ? "No account? Sign Up" : "Have account? Login"}</button></div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-slate-100 text-slate-800 overflow-hidden relative font-sans">
      {/* Sidebar */}
      <div className={`w-full md:w-80 lg:w-96 flex flex-col bg-white border-r border-slate-200 transition-all ${activeChat ? 'hidden md:flex' : 'flex'}`}>
        <div className="p-4 flex items-center justify-between bg-emerald-600 text-white shadow-lg">
          <div className="flex items-center gap-3 overflow-hidden">
            <img src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${user.uid}`} className="h-10 w-10 rounded-full border-2 border-white/20" alt="Avatar" />
            <div className="truncate"><h2 className="font-bold truncate text-sm">{user.email?.split('@')[0]}</h2><p className="text-[10px] text-emerald-100 uppercase font-bold tracking-tighter">Online</p></div>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={() => setShowAddContact(true)} className="p-2 hover:bg-white/10 rounded-xl transition-colors"><UserPlus size={18} /></button>
            <button onClick={handleLogout} className="p-2 hover:bg-white/10 rounded-xl transition-colors"><LogOut size={18} /></button>
          </div>
        </div>
        <div className="p-4 bg-slate-50 border-b border-slate-200">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">My ID</p>
          <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg p-2 shadow-sm">
            <code className="text-[10px] text-slate-500 truncate flex-1 font-mono">{user.uid}</code>
            <button onClick={() => copyIdToClipboard(user.uid)} className="text-emerald-600">{copySuccess ? <Check size={14} /> : <Copy size={14} />}</button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto custom-scrollbar">
          {contacts.map((contact) => (
            <button key={contact.uid} onClick={() => setActiveChat(contact)} className={`w-full flex items-center gap-4 p-4 hover:bg-slate-50 transition-all border-b border-slate-50 text-left relative ${activeChat?.uid === contact.uid ? 'bg-emerald-50' : ''}`}>
              <div className="relative"><img src={contact.photoURL} className="h-12 w-12 rounded-full border border-slate-200" alt="" /><div className="absolute bottom-0 right-0 h-3 w-3 bg-emerald-500 border-2 border-white rounded-full"></div></div>
              <div className="flex-1 min-w-0"><h3 className="font-bold text-slate-800 truncate text-sm">{contact.displayName}</h3><p className="text-xs text-slate-400 truncate mt-0.5">Click to chat</p></div>
              {unreadCounts[contact.uid] > 0 && (
                <div className="bg-emerald-500 text-white text-[10px] font-bold h-5 w-5 rounded-full flex items-center justify-center shadow-lg">{unreadCounts[contact.uid]}</div>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Main Chat Area */}
      <div className={`flex-1 flex flex-col bg-white transition-all ${!activeChat ? 'hidden md:flex' : 'flex'}`}>
        {activeChat ? (
          <>
            <div className="p-4 border-b border-slate-200 flex items-center gap-4 bg-white sticky top-0 z-20 shadow-sm">
              <button onClick={() => setActiveChat(null)} className="md:hidden p-1 hover:bg-slate-100 rounded-full text-slate-500"><X size={20} /></button>
              <img src={activeChat.photoURL} className="h-9 w-9 rounded-full shadow-sm" alt="" />
              <div className="flex-1"><h2 className="font-bold text-slate-800 text-sm">{activeChat.displayName}</h2><p className="text-[10px] text-emerald-500 font-bold uppercase">Active Now</p></div>
              <div className="flex items-center gap-1">
                <button onClick={() => startCall('audio')} className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-full"><Phone size={20} /></button>
                <button onClick={() => startCall('video')} className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-full"><Video size={22} /></button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-6 bg-[#efe7de]">
              {messages.map((msg) => (
                <div key={msg.id} className={`flex ${msg.senderId === user.uid ? 'justify-end' : 'justify-start'} group relative`}>
                  <div className={`max-w-[85%] md:max-w-[70%] px-3.5 py-2 rounded-xl shadow-sm relative ${msg.senderId === user.uid ? 'bg-[#dcf8c6] text-slate-800 rounded-tr-none' : 'bg-white text-slate-800 rounded-tl-none'}`}>
                    <div className={`absolute top-0 -translate-y-full flex gap-1 bg-white border border-slate-200 p-1.5 rounded-full shadow-lg opacity-0 group-hover:opacity-100 transition-opacity z-10 ${msg.senderId === user.uid ? 'right-0' : 'left-0'}`}>
                      {EMOJI_LIST.map(e => ( <button key={e} onClick={() => reactToMessage(msg.id, e)} className="hover:scale-150 transition-transform px-1">{e}</button> ))}
                    </div>
                    {msg.attachment && (
                      <div className="mb-2">
                        {msg.attachment.type.startsWith('image/') ? <img src={msg.attachment.data} className="rounded-lg max-h-60 w-auto border border-black/5 shadow-sm" alt="" /> : <div className="flex items-center gap-3 p-3 bg-black/5 rounded-lg border border-black/5"><FileText size={20} /><div className="flex-1 truncate text-xs font-bold">{msg.attachment.name}</div><a href={msg.attachment.data} download={msg.attachment.name} className="p-1.5 bg-black/5 rounded hover:bg-black/10 transition-colors"><Download size={14} /></a></div>}
                      </div>
                    )}
                    {msg.text && <p className="text-[13px] leading-relaxed whitespace-pre-wrap">{msg.text}</p>}
                    {msg.reactions && Object.keys(msg.reactions).length > 0 && (
                      <div className="absolute -bottom-2.5 right-1 flex -space-x-1.5">
                        {Object.values(msg.reactions).slice(0, 3).map((e, i) => ( <div key={i} className="bg-white border border-slate-100 rounded-full px-1 shadow-sm text-[10px] leading-none py-0.5">{e}</div> ))}
                      </div>
                    )}
                    <div className="flex items-center justify-end gap-1 mt-1 text-[9px] font-bold text-slate-400">
                      {msg.timestamp?.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      {msg.senderId === user.uid && <div className={msg.read ? 'text-emerald-500' : 'text-slate-300'}>✓✓</div>}
                    </div>
                  </div>
                </div>
              ))}
              <div ref={scrollRef} />
            </div>

            <form onSubmit={sendMessage} className="p-3 border-t border-slate-200 flex items-center gap-2 bg-slate-50">
              <button type="button" onClick={() => fileInputRef.current.click()} className="p-2 text-slate-400 hover:text-emerald-600 transition-colors"><Paperclip size={20} /></button>
              <input type="file" ref={fileInputRef} onChange={handleFileUpload} className="hidden" />
              <input value={newMessage} onChange={(e) => setNewMessage(e.target.value)} placeholder="Type a message..." className="flex-1 bg-white border border-slate-200 rounded-full px-4 py-2.5 text-[13px] outline-none shadow-sm focus:border-emerald-500 transition-all" />
              <button type="submit" disabled={!newMessage.trim()} className="p-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white rounded-full transition-all shadow-md"><Send size={18} /></button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-400 p-8 text-center bg-[#f0f2f5]"><div className="w-20 h-20 bg-emerald-50 rounded-full flex items-center justify-center mb-6"><MessageSquare size={40} className="text-emerald-500" /></div><h2 className="text-2xl font-bold text-slate-700 mb-2">WhatsApp Clone</h2><p className="max-w-xs text-xs">Send secure messages, files, and start HD video calls instantly. Use Unique IDs to connect.</p></div>
        )}
      </div>

      {/* Call UI Overlays */}
      {callStatus !== 'idle' && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/95 backdrop-blur-xl p-4">
          <div className={`w-full max-w-4xl h-full max-h-[600px] relative ${callType === 'video' ? 'bg-black' : 'bg-slate-800'} rounded-[32px] shadow-2xl overflow-hidden flex flex-col items-center justify-center animate-in zoom-in duration-300`}>
            {callType === 'video' && remoteStream && <video ref={remoteVideoRef} autoPlay playsInline className="absolute inset-0 w-full h-full object-cover" />}
            <div className={`relative z-10 flex flex-col items-center space-y-6 ${callType === 'video' && callStatus === 'active' ? 'opacity-0 hover:opacity-100 transition-opacity p-8 absolute bottom-0 w-full' : ''}`}>
              <img src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${callStatus === 'incoming' ? callData?.callerId : activeChat?.uid}`} className="h-28 w-28 rounded-full border-4 border-emerald-500 shadow-2xl" alt="" />
              <div className="text-center text-white"><h3 className="text-2xl font-bold">{callStatus === 'incoming' ? callData?.callerName : activeChat?.displayName}</h3><p className="text-emerald-400 text-[10px] font-bold uppercase tracking-widest mt-1 animate-pulse">{callStatus === 'calling' ? 'Calling...' : callStatus === 'incoming' ? 'Incoming...' : 'On Call'}</p></div>
            </div>
            {callType === 'video' && localStream && <div className="absolute top-6 right-6 w-32 aspect-[3/4] rounded-2xl overflow-hidden border-2 border-white/20 shadow-xl z-20"><video ref={localVideoRef} autoPlay playsInline muted className="w-full h-full object-cover" /></div>}
            <div className="absolute bottom-12 flex items-center gap-8 z-30">
              {callStatus === 'incoming' && <button onClick={acceptCall} className="p-6 bg-emerald-500 hover:bg-emerald-600 rounded-full shadow-lg shadow-emerald-500/30 transition-all hover:scale-110"><Phone size={32} className="text-white" /></button>}
              <button onClick={endCall} className="p-6 bg-red-500 hover:bg-red-600 rounded-full shadow-lg shadow-red-500/30 transition-all hover:scale-110"><PhoneOff size={32} className="text-white" /></button>
            </div>
            <audio ref={remoteAudioRef} autoPlay className="hidden" />
          </div>
        </div>
      )}

      {/* Slide-in Notification Popup */}
      {notification && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[200] w-full max-w-sm px-4 animate-in slide-in-from-top duration-300">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 p-4 flex items-center gap-4 cursor-pointer" onClick={() => setNotification(null)}>
            <img src={notification.photo} className="h-10 w-10 rounded-full shadow-sm" alt="" />
            <div className="flex-1 min-w-0">
              <h4 className="text-xs font-bold text-slate-800">{notification.sender}</h4>
              <p className="text-[11px] text-slate-500 truncate">{notification.text}</p>
            </div>
            <div className="p-1.5 bg-emerald-50 text-emerald-600 rounded-full"><Bell size={14} /></div>
          </div>
        </div>
      )}

      {/* Add Friend Modal */}
      {showAddContact && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
          <div className="w-full max-w-sm bg-white rounded-3xl shadow-2xl p-6 space-y-5 animate-in slide-in-from-bottom duration-300">
            <div className="flex items-center justify-between"><h3 className="text-xl font-bold">Add Friend</h3><button onClick={() => setShowAddContact(false)}><X size={20} /></button></div>
            <div className="space-y-2"><label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Friend's Unique ID</label><input value={searchId} onChange={(e) => setSearchId(e.target.value)} placeholder="Enter ID here..." className="w-full border-2 border-slate-100 bg-slate-50 rounded-2xl px-4 py-3 text-sm focus:border-emerald-500 outline-none font-mono" /></div>
            {error && <p className="text-red-500 text-xs font-bold">{error}</p>}
            <button onClick={addContact} className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3.5 rounded-2xl shadow-lg transition-all active:scale-95">Find & Add</button>
          </div>
        </div>
      )}

      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 4px; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #e2e8f0; border-radius: 10px; }
      `}</style>
    </div>
  );
};

export default App;