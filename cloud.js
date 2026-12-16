// Вход и хранение данных пользователя в Firebase (Auth + Firestore).
// Главная страница общается с модулем через window.cloud и события cloud-*.
const V = '11.0.2';
const cfg = window.FIREBASE_CONFIG;
const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

if (!cfg || !cfg.apiKey) {
  emit('cloud-off', { reason: 'no-config' });
} else {
  try {
    const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
    const A = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`);
    const F = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`);

    const app = initializeApp(cfg);
    const auth = A.getAuth(app);
    auth.languageCode = 'ru';
    const db = F.getFirestore(app);
    const LINK_KEY = 'nosugar.linkEmail';
    const here = () => location.origin + location.pathname;
    let unsub = null;

    const ref = uid => F.doc(db, 'users', uid);

    window.cloud = {
      signIn: (email, pass) => A.signInWithEmailAndPassword(auth, email, pass),
      signUp: async (email, pass, name) => {
        const c = await A.createUserWithEmailAndPassword(auth, email, pass);
        if (name) await A.updateProfile(c.user, { displayName: name });
        emit('cloud-user', { user: info(c.user) });
        return c;
      },
      reset: email => A.sendPasswordResetEmail(auth, email, { url: here() }),
      sendLink: async email => {
        await A.sendSignInLinkToEmail(auth, email, { url: here(), handleCodeInApp: true });
        localStorage.setItem(LINK_KEY, email);
      },
      google: async () => {
        const p = new A.GoogleAuthProvider();
        p.setCustomParameters({ prompt: 'select_account' });
        try { return await A.signInWithPopup(auth, p); }
        catch (e) {
          if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') return A.signInWithRedirect(auth, p);
          throw e;
        }
      },
      signOut: () => A.signOut(auth),
      rename: async name => { await A.updateProfile(auth.currentUser, { displayName: name }); emit('cloud-user', { user: info(auth.currentUser) }); },
      push: async (data) => {
        const u = auth.currentUser; if (!u) return;
        await F.setDoc(ref(u.uid), { data: JSON.stringify(data), name: u.displayName || '', email: u.email || '', updated: F.serverTimestamp(), v: 1 }, { merge: true });
        emit('cloud-saved', { at: Date.now() });
      },
      removeAll: async () => {
        const u = auth.currentUser; if (!u) return;
        await F.deleteDoc(ref(u.uid));
        await A.deleteUser(u);
      }
    };

    function info(u) {
      if (!u) return null;
      return { uid: u.uid, email: u.email || '', name: u.displayName || '', photo: u.photoURL || '',
        providers: u.providerData.map(p => p.providerId), created: u.metadata.creationTime, verified: u.emailVerified };
    }

    // Вход по ссылке из письма
    if (A.isSignInWithEmailLink(auth, location.href)) {
      let email = localStorage.getItem(LINK_KEY);
      if (!email) email = window.prompt('Для входа подтвердите почту, на которую пришла ссылка');
      if (email) {
        try { await A.signInWithEmailLink(auth, email, location.href); localStorage.removeItem(LINK_KEY); emit('cloud-msg', { text: 'Вход по ссылке выполнен' }); }
        catch (e) { emit('cloud-error', { code: e.code }); }
      }
      history.replaceState(null, '', here() + location.hash);
    }
    A.getRedirectResult(auth).catch(e => emit('cloud-error', { code: e.code }));

    A.onAuthStateChanged(auth, u => {
      if (unsub) { unsub(); unsub = null; }
      emit('cloud-user', { user: info(u) });
      if (!u) return;
      let first = true;
      unsub = F.onSnapshot(ref(u.uid), { includeMetadataChanges: false }, snap => {
        if (snap.metadata.hasPendingWrites) return;
        let data = null;
        if (snap.exists()) { try { data = JSON.parse(snap.data().data || 'null'); } catch (e) { data = null; } }
        emit('cloud-state', { data, first, fromCache: snap.metadata.fromCache });
        first = false;
      }, e => emit('cloud-error', { code: e.code }));
    });
    emit('cloud-ready', {});
  } catch (e) {
    console.error(e);
    emit('cloud-off', { reason: 'load-failed' });
  }
}
