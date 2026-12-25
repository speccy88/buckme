![BuckMe on a deep purple background with a satin ribbon and lavender allowance tokens](docs/media/buckme-hero.webp)

# BuckMe family allowance tracker

[Open BuckMe in your browser](https://speccy88.github.io/buckme/) · [Explore the app](#explore-the-app) · [Start with Docker](#start-with-docker)

Use the browser version on one shared device, or run the Docker version to access the same family accounts from several devices. Both versions support profiles, credits, transfers, four-character deposit keys and transaction history. Amounts are in Canadian dollars.

French is the default. Choose **EN** in the header for English or **FR** to switch back. BuckMe remembers your choice and formats dates and amounts in the selected language.

## Use the browser version

1. Open [BuckMe on GitHub Pages](https://speccy88.github.io/buckme/) in a current browser with site storage enabled.
2. Select **Configurer les profils** (**Set up profiles**). The username is `admin`. Choose and confirm your admin password on first sign-in. If you already have profiles, select **Connexion admin** (**Admin sign in**) to set the password without changing their balances.
3. Select **Ajouter un profil** (**Add profile**) for each family member. Use **Créditer** (**Add funds**) for a direct credit or **Nouvelle clé** (**New key**) for a one-time deposit.
4. Sign out and choose a profile in the same browser. Set a unique password at first sign-in. Use **Déposer** (**Deposit**) to redeem a key or **Envoyer** (**Send money**) to transfer funds to another profile.

### Storage and backups

The JavaScript app saves the family records in `localStorage` under `buckme:local:v1`. Sign-in state uses `sessionStorage` per tab. The app makes no account API calls. Other devices, browsers, browser profiles and Docker installations have independent records. A key works only in the records where it was issued.

**Back up before clearing site data or switching browsers.** In the admin view, choose **Sauvegardes** (**Backups**) → **Download backup**. To move the records, open the same menu in the destination browser and choose **Restore backup**. Select the JSON file, check the filename, then confirm **Replace data**. Restoring replaces the entire local record, including balances, family member passwords and the used status of deposit keys. Keep using one copy to avoid divergent balances. Private browsing may discard records when the window closes.

The first person to complete admin setup sets the password for this browser profile. Its salted hash stays separate from family backups, so restoring a backup keeps the destination browser’s admin password. Anyone with access to the browser can inspect or change local records. Other sites under the same origin (`https://speccy88.github.io`) share its storage. Use nicknames and passwords unique to BuckMe. Keep backups private because they include account details, deposit keys and salted password hashes. The browser records and backups are unencrypted. Use this version for informal allowance tracking.

### Build and update the static site

With Node.js 22.13 or later, run these commands from the repository root.

```sh
npm ci
npm test
npm run build:pages
npm run preview:pages
```

Open the localhost address printed by Vite. The browser build requires HTTPS or localhost for Web Crypto and the Web Locks API. Relative asset paths support the `/buckme/` project URL. The default `npm run build` still produces the server version in `dist/`.

To update GitHub Pages after rebuilding, publish the contents of `dist-pages/` to the root of the `gh-pages` branch with a GitHub account that can push to the repository.

```sh
npx gh-pages -d dist-pages --nojekyll
```

## Explore the app

### A balance they can check themselves

The balance, send and deposit buttons, and recent activity fit on one desktop screen.

[![BuckMe’s English desktop account view with a purple balance card and recent activity](docs/media/account-desktop-en.webp)](docs/media/account-desktop-en.webp)

### The same account on a phone

A member can check their balance in French or redeem a deposit key in English. The layout also adapts to tablets.

| Account view · Français | Deposit screen · English |
| :---: | :---: |
| <img src="docs/media/account-iphone-fr.webp" alt="The French account dashboard on an iPhone-sized screen" width="295"> | <img src="docs/media/deposit-iphone-en.webp" alt="The English deposit-key form on an iPhone-sized screen" width="295"> |

### One place for parents to manage the allowance

Create profiles, credit accounts, and see which deposit keys have already been used. You choose the value of each key. It can be redeemed once.

[![BuckMe’s French desktop admin view with profile balances, credit controls, and deposit keys](docs/media/admin-desktop-fr.webp)](docs/media/admin-desktop-fr.webp)

*Screenshots are from the running app with sample accounts.*

## Start with Docker

With Docker running and Compose installed, clone the repository and start BuckMe.

```sh
git clone https://github.com/speccy88/buckme.git
cd buckme
docker compose up --build -d
```

Open [BuckMe on this computer](http://localhost:8080). To open it on a phone or tablet on the same Wi-Fi, use `http://<host-LAN-IP>:8080`. To choose a different port, run `BUCKME_PORT=8090 docker compose up -d`.

### Set up your family

1. Choose **Connexion admin** (**Admin sign in**) and enter `admin` for both the username and password.
2. Choose **Ajouter un profil** (**Add profile**) for each person. A first name is required and a last name is optional. Family members choose their own passwords the first time they sign in.
3. Choose **Créditer** (**Add funds**) to credit an account right away or **Nouvelle clé** (**New key**) to make a deposit key to hand to someone. They enter it under **Déposer** (**Deposit**).

## Back up the Docker database

BuckMe stores profiles, balances, transactions, deposit keys, and sessions in SQLite. Docker Compose keeps the database in the `buckme_buckme-data` volume across container restarts. To copy a consistent backup, stop BuckMe briefly while you copy its data directory.

```sh
docker compose stop buckme
docker compose cp buckme:/data "buckme-backup-$(date +%Y%m%d-%H%M%S)"
docker compose start buckme
```
