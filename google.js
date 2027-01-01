// Google 登入與 Firestore 存取。每位使用者一份文件：users/{uid} = {data, rev, updatedAt}
import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {getFirestore, doc, getDoc, runTransaction, serverTimestamp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore-lite.js';

export default function connect(config) {
  const app = initializeApp(config), auth = getAuth(app), db = getFirestore(app);
  auth.languageCode = 'zh-TW';
  const ref = uid => doc(db, 'users', uid);
  return {
    onUser: f => onAuthStateChanged(auth, u => f(u && {uid: u.uid, name: u.displayName || u.email || 'Google 帳號'})),
    signIn() {
      const p = new GoogleAuthProvider();
      p.setCustomParameters({prompt: 'select_account'});
      return signInWithPopup(auth, p);
    },
    signOut: () => signOut(auth),
    async pull(uid) {
      const s = await getDoc(ref(uid));
      return s.exists() ? {rev: s.data().rev, data: s.data().data} : null;
    },
    // 只有雲端版本仍是 base 時才寫入，回傳新版本號；否則丟出 conflict
    push: (uid, base, data) => runTransaction(db, async tx => {
      const s = await tx.get(ref(uid)), rev = s.exists() ? s.data().rev : 0;
      if (rev !== base) throw Object.assign(new Error('conflict'), {conflict: true});
      tx.set(ref(uid), {data, rev: rev + 1, updatedAt: serverTimestamp()});
      return rev + 1;
    }),
  };
}
