/* ==========================================================================
   Configuración de Firebase (una base de datos por módulo)
   Son las mismas bases que usaba cada página: no se cambió ningún dato.
   ========================================================================== */
window.FIREBASE_CONFIGS = {
    // Calendario de actividades
    calendario: {
        apiKey: "AIzaSyBR98d1aJeW5nNdTrGDi97kOeHjIN9ZUtg",
        authDomain: "base-de-datos-a9c56.firebaseapp.com",
        databaseURL: "https://base-de-datos-a9c56-default-rtdb.firebaseio.com",
        projectId: "base-de-datos-a9c56",
        storageBucket: "base-de-datos-a9c56.firebasestorage.app",
        messagingSenderId: "230400091318",
        appId: "1:230400091318:web:c7e81691c044baeff6b217"
    },

    // Campamento: inscripciones y abonos
    campamento: {
        apiKey: "AIzaSyBSSpvqqpfulrPg9mWV7pyxE201wSYbSNc",
        authDomain: "base-campamento.firebaseapp.com",
        databaseURL: "https://base-campamento-default-rtdb.firebaseio.com",
        projectId: "base-campamento",
        storageBucket: "base-campamento.firebasestorage.app",
        messagingSenderId: "464178200328",
        appId: "1:464178200328:web:28b95d32f9e9b9b76736bd",
        measurementId: "G-9LY1F568E1"
    },

    // Contabilidad y finanzas del fondo
    finanzas: {
        apiKey: "AIzaSyDbznvOi64PR13UX5hSL0_kFffiqprDhBs",
        authDomain: "base-contabilidad-6fb43.firebaseapp.com",
        databaseURL: "https://base-contabilidad-6fb43-default-rtdb.firebaseio.com",
        projectId: "base-contabilidad-6fb43",
        storageBucket: "base-contabilidad-6fb43.firebasestorage.app",
        messagingSenderId: "1047864169826",
        appId: "1:1047864169826:web:e7aca0d085934fc07d483b",
        measurementId: "G-904Z0GEFL0"
    },

    // Cumpleaños
    cumpleanos: {
        apiKey: "AIzaSyA2ks3PceJQafDNnmFXYFzw34DNzz6p3Tc",
        authDomain: "base-cumpleanos.firebaseapp.com",
        databaseURL: "https://base-cumpleanos-default-rtdb.firebaseio.com",
        projectId: "base-cumpleanos",
        storageBucket: "base-cumpleanos.firebasestorage.app",
        messagingSenderId: "564323590998",
        appId: "1:564323590998:web:88e68d2c3ca575bb63acf7",
        measurementId: "G-DZG8WN6SWT"
    }
};
