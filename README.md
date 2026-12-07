![BuckMe on a deep purple background with a satin ribbon and lavender allowance tokens](docs/media/buckme-hero.webp)

# Give pocket money a place of its own

**Saturday allowance just landed.** Hand over a four-character key, and a few taps later the deposit shows up in your kid’s account. BuckMe is a family allowance app you host at home, with accounts for the kids and a separate dashboard for parents.

French is the default. Choose **EN** in the header for English or **FR** to switch back. BuckMe remembers your choice and formats dates and amounts in the selected language.

[Explore the app](#explore-the-app) · [Start with Docker](#start-with-docker) · [Back up your data](#back-up-your-data)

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

## Back up your data

BuckMe stores profiles, balances, transactions, deposit keys, and sessions in SQLite. Docker Compose keeps the database in the `buckme_buckme-data` volume across container restarts. To copy a consistent backup, stop BuckMe briefly while you copy its data directory.

```sh
docker compose stop buckme
docker compose cp buckme:/data "buckme-backup-$(date +%Y%m%d-%H%M%S)"
docker compose start buckme
```
