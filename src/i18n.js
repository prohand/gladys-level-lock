// -----------------------------------------------------------------------------
// Texts shown by the code (connection status, action messages, widget), in the
// four languages of the manifest. Gladys picks the user's language from these
// multi-language objects, `en` being the fallback.
// -----------------------------------------------------------------------------

import { BOLT_STATE, DOOR_STATE } from './level/models.js';

export const MESSAGES = {
  notConfigured: {
    en: 'Enter the email and password of your Level account.',
    fr: 'Saisissez l’email et le mot de passe de votre compte Level.',
    de: 'Geben Sie die E-Mail und das Passwort Ihres Level-Kontos ein.',
    es: 'Introduzca el email y la contraseña de su cuenta Level.',
  },
  twoFactor: {
    en: 'Two-factor authentication: run “Send the verification code”, then “Confirm the code”.',
    fr: 'Double authentification : lancez « Envoyer le code », puis « Valider le code ».',
    de: 'Zwei-Faktor-Authentifizierung: „Code senden“ ausführen, dann „Code bestätigen“.',
    es: 'Verificación en dos pasos: ejecute «Enviar el código» y luego «Validar el código».',
  },
  badCredentials: {
    en: 'Level refused the email or password.',
    fr: 'Level a refusé l’email ou le mot de passe.',
    de: 'Level hat die E-Mail oder das Passwort abgelehnt.',
    es: 'Level rechazó el email o la contraseña.',
  },
  badKey: {
    en: 'The password does not decrypt the Level signing key: check it.',
    fr: 'Le mot de passe ne déchiffre pas la clé de signature Level : vérifiez-le.',
    de: 'Das Passwort entschlüsselt den Level-Signaturschlüssel nicht: bitte prüfen.',
    es: 'La contraseña no descifra la clave de firma de Level: compruébela.',
  },
  unreachable: {
    en: 'Level cloud unreachable, retrying at the next refresh.',
    fr: 'Cloud Level injoignable, nouvel essai au prochain rafraîchissement.',
    de: 'Level-Cloud nicht erreichbar, neuer Versuch bei der nächsten Aktualisierung.',
    es: 'Nube de Level inaccesible, nuevo intento en la próxima actualización.',
  },
  noCodeExpected: {
    en: 'No verification code is expected: the integration is not waiting for one.',
    fr: 'Aucun code n’est attendu : l’intégration n’en a pas demandé.',
    de: 'Es wird kein Code erwartet: die Integration hat keinen angefordert.',
    es: 'No se espera ningún código: la integración no ha pedido ninguno.',
  },
  codeSent: {
    en: 'Code sent: enter it in “Confirm the code”.',
    fr: 'Code envoyé : saisissez-le dans « Valider le code ».',
    de: 'Code gesendet: geben Sie ihn unter „Code bestätigen“ ein.',
    es: 'Código enviado: introdúzcalo en «Validar el código».',
  },
  noLock: {
    en: 'No lock in this Level account.',
    fr: 'Aucune serrure dans ce compte Level.',
    de: 'Kein Schloss in diesem Level-Konto.',
    es: 'Ninguna cerradura en esta cuenta Level.',
  },
};

/** "Connected: 2 lock(s) (Front door, Garage)." */
export function connectedMessage(locks) {
  let names = locks.map((lock) => lock.name).join(', ');
  // The message is a toast too: 200 characters at most.
  if (names.length > 120) {
    names = `${names.slice(0, 119)}…`;
  }
  const count = locks.length;
  return {
    en: `Connected: ${count} lock(s) (${names}).`,
    fr: `Connecté : ${count} serrure(s) (${names}).`,
    de: `Verbunden: ${count} Schloss/Schlösser (${names}).`,
    es: `Conectado: ${count} cerradura(s) (${names}).`,
  };
}

export const BOLT_LABELS = {
  [BOLT_STATE.LOCKED]: { en: 'Locked', fr: 'Verrouillée', de: 'Verriegelt', es: 'Cerrada' },
  [BOLT_STATE.UNLOCKED]: {
    en: 'Unlocked',
    fr: 'Déverrouillée',
    de: 'Entriegelt',
    es: 'Abierta',
  },
  [BOLT_STATE.JAMMED]: { en: 'Jammed', fr: 'Bloquée', de: 'Blockiert', es: 'Atascada' },
  [BOLT_STATE.UNKNOWN]: { en: 'Unknown', fr: 'Inconnu', de: 'Unbekannt', es: 'Desconocido' },
};

export const DOOR_LABELS = {
  [DOOR_STATE.OPEN]: {
    en: 'door open',
    fr: 'porte ouverte',
    de: 'Tür offen',
    es: 'puerta abierta',
  },
  [DOOR_STATE.CLOSED]: {
    en: 'door closed',
    fr: 'porte fermée',
    de: 'Tür zu',
    es: 'puerta cerrada',
  },
};

export const BATTERY_LOW_LABEL = {
  en: 'low battery',
  fr: 'pile faible',
  de: 'Batterie schwach',
  es: 'batería baja',
};

export const SOURCE_LABELS = {
  manual: { en: 'by hand', fr: 'à la main', de: 'von Hand', es: 'a mano' },
  keypad: { en: 'keypad', fr: 'clavier', de: 'Tastenfeld', es: 'teclado' },
  touch: { en: 'touch', fr: 'toucher', de: 'Berührung', es: 'toque' },
  auto_lock: {
    en: 'auto-lock',
    fr: 'verrouillage auto',
    de: 'Auto-Verriegelung',
    es: 'cierre automático',
  },
  app: { en: 'Level app', fr: 'appli Level', de: 'Level-App', es: 'app Level' },
  remote: { en: 'remote', fr: 'à distance', de: 'aus der Ferne', es: 'a distancia' },
  nfc: { en: 'NFC', fr: 'NFC', de: 'NFC', es: 'NFC' },
  smart_home: {
    en: 'smart home',
    fr: 'maison connectée',
    de: 'Smart Home',
    es: 'hogar conectado',
  },
  unknown: { en: 'unknown', fr: 'inconnu', de: 'unbekannt', es: 'desconocido' },
};

const LANGUAGES = ['en', 'fr', 'de', 'es'];

/** Join multi-language parts: join([a, ' · ', b]) -> { en, fr, de, es }. */
export function join(parts) {
  return Object.fromEntries(
    LANGUAGES.map((lang) => [
      lang,
      parts.map((part) => (typeof part === 'string' ? part : (part[lang] ?? part.en))).join(''),
    ]),
  );
}
