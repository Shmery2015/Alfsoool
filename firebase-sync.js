import { initializeApp, getApps, deleteApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore, doc, setDoc, getDoc, collection, getDocs, deleteDoc, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

let unsubscribeSnapshot = null;

function parseFirebaseConfig(raw) {
  if (!raw) return null;
  const cfg = JSON.parse(raw);
  if (!cfg.projectId || !cfg.apiKey) throw new Error("يجب أن يحتوي JSON على projectId و apiKey");
  return cfg;
}

async function getDbInstance(cfg) {
  const appName = "financePortalApp";
  const existing = getApps().find((a) => a.name === appName);
  if (existing) await deleteApp(existing);
  const app = initializeApp(cfg, appName);
  return getFirestore(app);
}

window.FirebaseBridge = {
  async connectAndSync(state, onRemoteState, onLog) {
    const cfg = parseFirebaseConfig(state.firebaseConfig);
    if (!cfg) throw new Error("إعدادات Firebase غير مكتملة.");
    const workspaceId = (state.workspaceId || "default-org").trim() || "default-org";
    const db = await getDbInstance(cfg);
    const metaRef = doc(db, "portals", workspaceId, "meta", "state");

    // رفع الحالة الحالية إن لم تكن موجودة أو تحديثها
    const snap = await getDoc(metaRef);
    if (!snap.exists()) {
      await setDoc(metaRef, {
        orgName: state.orgName,
        orgDetails: state.orgDetails,
        primaryColor: state.primaryColor,
        accentColor: state.accentColor,
        recoveryPhone: state.recoveryPhone,
        users: state.users,
        categories: state.categories,
        customFields: state.customFields,
        updatedAt: Date.now()
      });
    }

    if (unsubscribeSnapshot) unsubscribeSnapshot();
    unsubscribeSnapshot = onSnapshot(metaRef, (docSnap) => {
      if (docSnap.exists() && typeof onRemoteState === "function") {
        onRemoteState(docSnap.data());
      }
    });

    const txCol = collection(db, "portals", workspaceId, "transactions");
    const txSnap = await getDocs(txCol);
    const remoteTx = txSnap.docs.map((d) => d.data());
    if (remoteTx.length && typeof onRemoteState === "function") {
      onRemoteState({ transactions: remoteTx.sort((a, b) => (b.id || 0) - (a.id || 0)) });
    }

    if (typeof onLog === "function") {
      onLog(`متصل بـ Firebase Firestore (Workspace: ${workspaceId}) — المزامنة اللحظية مفعّلة.`);
    }
    return true;
  },

  async pushState(state, onLog) {
    if (!state.dbConnected || !state.firebaseConfig) return;
    const cfg = parseFirebaseConfig(state.firebaseConfig);
    const workspaceId = (state.workspaceId || "default-org").trim() || "default-org";
    const db = await getDbInstance(cfg);
    const metaRef = doc(db, "portals", workspaceId, "meta", "state");
    await setDoc(metaRef, {
      orgName: state.orgName,
      orgDetails: state.orgDetails,
      primaryColor: state.primaryColor,
      accentColor: state.accentColor,
      recoveryPhone: state.recoveryPhone,
      users: state.users,
      categories: state.categories,
      customFields: state.customFields,
      updatedAt: Date.now()
    }, { merge: true });

    for (const tx of state.transactions.slice(0, 100)) {
      await setDoc(doc(db, "portals", workspaceId, "transactions", String(tx.id)), tx, { merge: true });
    }
    if (typeof onLog === "function") onLog("تمت مزامنة التغييرات مع Firestore.");
  },

  async disconnect(onLog) {
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
    if (typeof onLog === "function") onLog("تم فصل المزامنة السحابية والعودة للحفظ المحلي.");
  }
};