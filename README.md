# Vélo Salon

Séances de home trainer en groupe pendant un appel Google Meet, peu importe l'application de chacun (Zwift, MyWhoosh, Rouvy, TrainingPeaks Virtual… ou aucune).

Site : https://felixroy1.github.io/velo-salon/

| Page | Pour qui | Rôle |
|---|---|---|
| `index.html` | Tout le monde | Accueil : « Animer une séance » ou « Rejoindre une séance ». Le lien d'invitation `…/?salle=CODE` mène directement au formulaire pour rejoindre. |
| `hote.html` | Hôte | Écran à partager dans Meet : séance en % de FTP, décompte 3-2-1-GO synchronisé, salle avec code et PIN, invitation. |
| `tableau.html` | Hôte (privé) | Watts et cadence de chaque athlète en direct. À ouvrir dans une autre fenêtre, non partagée. |
| `athlete.html` | Athlètes | Rejoindre avec code + PIN, puis : **avec appli** (lecture seule des watts, l'appli garde le contrôle) ou **sans appli** (la page pilote le home trainer en ERG selon la FTP). |

Vue **Course** (hôte et athlètes) : boucle virtuelle de 5 km, vitesse et distance calculées à partir des watts, minicarte et classement (`map.js`).

Thème clair ou sombre : le bouton soleil/lune en haut de chaque page passe de Auto (suit l'appareil) à Clair puis Sombre. Le choix est gardé sur l'appareil (`theme.js`).

Fichiers : `workout.js` (lecture .zwo/.erg/.mrc/.fit), `ui.js` (affichage partagé), `net.js` (Firebase), `ble.js` (Bluetooth FTMS / Cycling Power + simulateur), `config.js` (projet Firebase), `database.rules.json` (règles de sécurité à coller dans la console Firebase).

**Tester sans réseau ni vélo** : ajouter `?test` à l'adresse des trois pages (ex. `?test` sur l'accueil) dans le même navigateur, et choisir « Tester sans vélo (simulateur) ».

Navigateurs athlètes : Chrome ou Edge (ordinateur, Android). Sur iPhone/iPad : appli gratuite Bluefy.

## Fin de séance : fichier .FIT

Pendant la séance, `athlete.html` enregistre une mesure par seconde dans le navigateur de l'athlète : watts, cadence, cardio, distance et vitesse virtuelles. À la fin, l'athlète clique sur « Télécharger le fichier .FIT » et importe le fichier dans Strava, Garmin Connect, TrainingPeaks ou intervals.icu. Une pause de l'hôte ne coupe pas la sortie. La suivante commence au prochain départ. C'est `fit.js` qui écrit le fichier.
