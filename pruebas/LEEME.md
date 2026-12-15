# Pruebas de las reglas de montos

Para programadores. Prueban `firestore.rules` en el emulador oficial de Firebase (no en el proyecto real).

```
cd pruebas
npm i firebase-tools @firebase/rules-unit-testing firebase
npx firebase emulators:exec --only firestore --project demo-alq "node reglas-montos.test.mjs"
```

Requiere Java instalado.
