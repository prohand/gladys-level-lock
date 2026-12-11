# Level Lock

Pilotez vos serrures connectées [Level](https://level.co) depuis Gladys : état verrouillé / déverrouillé, porte ouverte ou fermée, pile faible, verrouillage et déverrouillage à distance, scènes et tableau de bord.

L'intégration passe par le cloud Level, comme l'appli Level Home. Son API n'est pas officielle (elle a été documentée par la communauté Home Assistant) et peut changer sans préavis.

## Prérequis

- Une serrure Level (Level Bolt, Level Lock, Level Lock+…) installée avec l'appli **Level Home**.
- Un compte Level **propriétaire ou administrateur** de la serrure.
- Un **Level Connect** (pont Wi-Fi) pour verrouiller et déverrouiller depuis Gladys. Sans pont, Gladys affiche seulement l'état connu du cloud.

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **Level Lock** et cliquez sur **Installer**.
3. Attendez que le conteneur démarre : l'intégration apparaît dans la liste.

## Configuration

1. Ouvrez l'onglet **Configuration** de l'intégration.
2. Saisissez l'**email** (ou le numéro de téléphone au format international) et le **mot de passe** de votre compte Level, puis enregistrez.
3. L'intégration se connecte et affiche « Connecté ». Le bouton **Tester la connexion** liste les serrures trouvées.

Le mot de passe reste dans Gladys : il sert aussi à déchiffrer la clé qui signe les commandes envoyées à la serrure. Il n'est jamais envoyé en clair à Level, ni écrit dans les logs. Le jeton de session est gardé dans le volume `/data` de l'intégration, pour ne pas se reconnecter à chaque redémarrage.

### Double authentification

Si votre compte Level demande un code, l'état de connexion l'indique :

1. Cliquez sur **Envoyer le code** en choisissant l'email ou le SMS.
2. Saisissez le code reçu dans **Valider le code**.

L'intervalle de rafraîchissement (60 secondes par défaut, 30 au minimum) règle la fréquence de lecture de l'état dans le cloud Level.

## Appareils

Ouvrez l'onglet **Découverte** et ajoutez vos serrures. Chaque serrure apporte :

| Fonctionnalité | Valeur                                                                          |
| -------------- | ------------------------------------------------------------------------------- |
| Serrure        | 1 verrouillée, 0 déverrouillée. Commandable seulement avec un Level Connect.    |
| Porte          | Ouverte ou fermée, pour les serrures équipées du capteur de porte (Door Sense). |
| Pile faible    | 1 quand la serrure signale une pile faible (Level ne donne pas de pourcentage). |

Le badge **cloud** de chaque serrure passe à **injoignable** quand son Level Connect ne répond plus ; un point orange signale une serrure sans Level Connect.

Une commande peut prendre jusqu'à une minute : le cloud la relaie au pont, qui parle à la serrure en Bluetooth. Une commande dont le résultat est inconnu n'est jamais renvoyée automatiquement : vérifiez la porte avant de recommencer.

## Scènes et tableaux de bord

### Déclencheurs

- **Serrure verrouillée ou déverrouillée** : une serrure a été manœuvrée hors de Gladys. Filtrez par serrure, par opération et par moyen (clavier, à la main, verrouillage automatique, toucher, appli Level, à distance, NFC, maison connectée). Variables : `operation`, `source`, `lock_name`. Les commandes envoyées par Gladys ne le déclenchent pas, pour qu'une scène ne boucle jamais sur elle-même.
- **Serrure bloquée** : le pêne s'est arrêté à mi-course, la porte n'est pas sécurisée.
- **Pile de serrure faible** : à remplacer bientôt.
- **Level Connect hors ligne** : le pont Wi-Fi ne répond plus.

### Actions

- **Verrouiller ou déverrouiller une serrure Level** : renvoie `success` (effectué), `locked` (verrouillée ensuite) et `result` (réponse de la serrure : `success`, `door_open`, `stall`, `unknown`…).
- **Vérifier que tout est verrouillé** : lit le cloud tout de suite et renvoie `all_locked`, `not_locked_count` et `not_locked_names`. Idéal à l'heure du coucher ou avant d'armer l'alarme.

### Widget

Le widget **Serrures Level** montre toutes les serrures d'un coup d'œil : combien sont verrouillées, les portes ouvertes, les piles faibles, une ligne par serrure, la dernière activité, un bouton **Tout verrouiller** (avec confirmation) et un bouton **Actualiser**.

## Aide

Une question ou un problème ? Posez-la sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/prohand/gladys-level-lock/issues).
