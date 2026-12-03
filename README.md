# 🤖 Community AI Bot — Gestion de Communauté & Assistant IA

![Node.js](https://img.shields.io/badge/Node.js-18+-339933?style=for-the-badge&logo=node.js&logoColor=white)
![Discord.js](https://img.shields.io/badge/Discord.js-v14-5865F2?style=for-the-badge&logo=discord&logoColor=white)
![AI](https://img.shields.io/badge/AI-Groq%20LLM-F55036?style=for-the-badge)
![Hosting](https://img.shields.io/badge/Deploy-Render-46E3B7?style=for-the-badge&logo=render&logoColor=black)

Un bot Discord conçu en **Node.js** pour automatiser la gestion, la modération et l'animation d'un serveur communautaire, enrichi d'un assistant conversationnel propulsé par **l'IA (API Groq)**.

---

## 🎯 Objectifs techniques du projet

* **Architecture événementielle asynchrone :** Gestion des interactions Discord en temps réel via `discord.js` v14 (Slash Commands, événements membres, salons vocaux).
* **Intégration d'IA générative :** Connexion à une API LLM haute vitesse (**Groq**) pour offrir des réponses contextuelles et assister les membres directement sur le serveur.
* **Automatisation & Administration :** Simplification des tâches répétitives d'accueil, d'attribution de rôles et de modération.
* **Déploiement continu :** Hébergement cloud configuré sur **Render** avec gestion sécurisée des clés d'API via variables d'environnement (`.env`).

---

## ✨ Fonctionnalités principales

### 🧠 Intelligence Artificielle
* **Assistant conversationnel :** Réponses intelligentes aux questions des membres via commande dédiée ou mention.
* **Génération & aide communautaire :** Support instantané, résumé ou animation des discussions.

### 🛡️ Modération & Gestion de serveur
* **Modération rapide :** Commandes d'administration (`kick`, `ban`, `clear` / purge de messages, gestion des avertissements) avec contrôle strict des permissions.
* **Accueil & Rôles automatiques :** Attribution automatique de rôles à l'arrivée des nouveaux membres et messages de bienvenue personnalisés.
* **Gestion vocale :** Connexion et interaction dans les salons vocaux du serveur.
* **Commandes Slash (`/`) :** Interface native Discord moderne avec auto-complétion et validation des arguments.

---

## 🚀 Installation et déploiement local

1. **Cloner le dépôt :**
   ```bash
   git clone [https://github.com/Bilalzer/bot-.git](https://github.com/Bilalzer/bot-.git)
   cd bot-
