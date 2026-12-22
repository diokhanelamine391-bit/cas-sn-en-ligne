# Cas.Sn

Plateforme de discussion anonyme en direct. L’accueil présente le drapeau du Sénégal, un car rapide animé en 3D, la photo originale et les couleurs noir, bleu clair et blanc.

## Démarrer sur Windows

1. Installe Node.js 22.13 ou une version plus récente si nécessaire.
2. Décompresse le ZIP.
3. Dans Visual Studio Code, clique sur **Fichier → Ouvrir le dossier** et choisis le dossier cas-sn.
4. Clique sur **Terminal → Nouveau terminal**.
5. Saisis ces commandes, une par une.

~~~powershell
npm.cmd install
npm.cmd start
~~~

6. Ouvre http://localhost:3000 dans ton navigateur.

Pour arrêter le serveur, reviens au terminal et appuie sur Ctrl+C.

## Discussion

- Choisis ton profil, la personne recherchée et le thème, puis continue.
- L’accès coûte 150 F CFA pour 72 heures. Après activation, la recherche commence avec tes préférences.
- Les messages personnels apparaissent à droite et ceux du partenaire à gauche, sans heure affichée.
- Les boutons **Suivant**, **Quiz** et **Signaler** sont disponibles en discussion.
- **Voir les messages en aperçu** ouvre une conversation simulée sans paiement.
- **Mon accès** affiche la date d’expiration et un code pour retrouver l’accès. Les animations et la vibration des messages sont réglables selon le navigateur.

## Wave

Par défaut, le site utilise le lien Wave fourni pour 150 F CFA. Le bouton ouvre la page Wave dans un nouvel onglet. Avant de mettre le site en ligne, vérifie que Wave affiche bien **Joks Bussiness** et **150 F CFA**.

Après le paiement, la personne revient sur Cas.Sn et envoie sa référence de transaction. La demande reste en attente jusqu’à la vérification par le responsable dans Wave Business. Le lien seul ne transmet pas au site une confirmation automatique.

Dans le terminal du dossier cas-sn, liste les demandes.

~~~powershell
npm.cmd run wave:requests
~~~

Vérifie dans Wave Business que la transaction correspond à la référence et au montant. Pour approuver la demande numéro 1, saisis la commande suivante en remplaçant 1 par le numéro affiché.

~~~powershell
npm.cmd run wave:approve -- 1
~~~

Pour refuser une demande.

~~~powershell
npm.cmd run wave:reject -- 1
~~~

Une approbation active 72 heures d’accès. La personne peut cliquer sur **Vérifier l’état** pour actualiser son accès. Utilise les mêmes paramètres et le même dossier de données pour le serveur et les commandes de validation. Aucun renouvellement automatique n’est prévu.

Documentation Wave https://docs.wave.com/checkout

## Orange Money et réglages

Orange Money est facultatif. Pour l’activer avec PayDunya, copie .env.example vers .env, indique les trois clés de production PayDunya, une adresse HTTPS publique dans PUBLIC_URL et règle ORANGE_PAYDUNYA_ENABLED sur true. Vérifie auprès de PayDunya que le canal Orange Money Sénégal est disponible pour ton compte. Redémarre le serveur après chaque modification.

Le fichier .env permet aussi de modifier PORT, DATA_DIR et WAVE_PAYMENT_URL. Si tu changes le port local, adapte PUBLIC_URL. Pour tester sans paiement, règle PAYMENT_MODE sur free. Les modes sandbox et live utilisent PayDunya avec les clés correspondantes.

Documentation PayDunya https://developers.paydunya.com/doc/FR/http_json

## Données et signalements

Les accès, demandes de paiement et signalements sont conservés dans data/cas-sn.sqlite par défaut. Les messages sont transmis en direct et ne sont pas enregistrés. Pour consulter les signalements.

~~~powershell
npm.cmd run reports
~~~

Les salons et la file d’attente sont en mémoire et sont réinitialisés au redémarrage. Cette version est prévue pour un seul serveur. Avant une ouverture au public, organise la modération et définis les règles de conservation des données et les conditions d’utilisation.

## Fichiers

- server.js gère les discussions et les accès.
- lib contient la mise en relation et les données.
- public contient l’interface, les styles, la scène 3D et les images.
- scripts contient les commandes de gestion.
- test contient les tests automatisés.

Pour lancer les tests.

~~~powershell
npm.cmd test
~~~
