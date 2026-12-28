# Pont du lecteur d’empreintes

Le formulaire patient appelle le connecteur disponible dans `window.eClinicFingerprint` lorsque l’utilisateur choisit **Capturer avec le lecteur**.

Le connecteur doit exposer une méthode asynchrone :

```ts
declare global {
  interface Window {
    eClinicFingerprint?: {
      capture: () => Promise<string | { template: string; deviceName?: string }>;
    };
  }
}
```

`capture()` doit déclencher la capture via le SDK du lecteur et renvoyer le gabarit Base64 (et, facultativement, le nom du lecteur). Le formulaire demande ensuite le consentement du patient et soumet le gabarit au serveur, qui le chiffre avant stockage. L’application ne sauvegarde pas d’image brute.

Le modèle du lecteur et son SDK ne sont pas présents dans le projet ; il faut fournir le connecteur du fabricant pour relier la capture physique à ce pont.
