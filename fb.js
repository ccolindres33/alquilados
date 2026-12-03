// Conexión con Firebase. La página y la de los choferes usan este archivo.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, sendEmailVerification, signOut
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore, doc, collection, getDoc, getDocs, setDoc, updateDoc, addDoc, query, where,
  onSnapshot, runTransaction, writeBatch, serverTimestamp, Timestamp, increment
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { firebaseConfig } from './config.js';

export const app = initializeApp(firebaseConfig);
export const fs = getFirestore(app);
let _auth = null;
export function auth() { if (!_auth) _auth = getAuth(app); return _auth; }

export {
  onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, sendEmailVerification, signOut,
  doc, collection, getDoc, getDocs, setDoc, updateDoc, addDoc, query, where,
  onSnapshot, runTransaction, writeBatch, serverTimestamp, Timestamp, increment
};
