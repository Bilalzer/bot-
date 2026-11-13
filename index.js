const { Client, GatewayIntentBits, Events, Partials, REST, Routes, SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const express = require('express');
const Groq = require('groq-sdk');

// ⚠️ Variables de configuration sécurisées
const TOKEN = process.env.TOKEN ? process.env.TOKEN.trim() : undefined;
const GROQ_API_KEY = process.env.GROQ_API_KEY ? process.env.GROQ_API_KEY.trim() : undefined;

const OWNER_ID = '710969639974207630';
const ROLES_MESSAGE_ID = 'ID_DU_MESSAGE_ICI';
const LOGS_CHANNEL_ID = 'ID_DU_SALON_LOGS_ICI'; // Optionnel : met l'ID de ton salon #logs-modération

const groq = new Groq({ apiKey: GROQ_API_KEY });

// Associations Emoji -> Nom exact du rôle sur ton serveur Discord
const REACTION_ROLES = {
  // Rangs
  '💎': 'Diamant',
  '🟢': 'Émeraude',
  '🔵': 'Platine',
  '🥇': 'Gold',
  '🥈': 'Silver',
  '🥉': 'Bronze',
  '⚫': 'Iron',

  // Lanes / Postes
  '🗡️': 'Top',
  '🌲': 'Jungle',
  '🧙': 'Mid',
  '🏹': 'Adc',
  '🛡️': 'Support',
};

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessageReactions,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction],
});

// -------------------------------------------------------------
// 1. DÉFINITION DES COMMANDES SLASH (/say, /clear, /mute, /kick, /ban)
// -------------------------------------------------------------
const commands = [
  new SlashCommandBuilder()
    .setName('say')
    .setDescription('Fait parler le bot à ta place (Propriétaire uniquement)')
    .addStringOption(option =>
      option.setName('message')
        .setDescription('Le message que le bot doit envoyer')
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName('clear')
    .setDescription('Supprime un nombre spécifique de messages')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addIntegerOption(option =>
      option.setName('nombre')
        .setDescription('Nombre de messages à supprimer (1 à 100)')
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName('mute')
    .setDescription('Rendre muet un membre pendant une durée définie (en minutes)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption(option =>
      option.setName('membre')
        .setDescription('Le membre à rendre muet')
        .setRequired(true)
    )
    .addIntegerOption(option =>
      option.setName('duree')
        .setDescription('Durée du mute en minutes (ex: 5, 60, 1440 pour 24h)')
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName('raison')
        .setDescription('Raison du mute')
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Expulser un membre du serveur')
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
    .addUserOption(option =>
      option.setName('membre')
        .setDescription('Le membre à expulser')
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName('raison')
        .setDescription('Raison de l\'expulsion')
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Bannir un membre du serveur')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addUserOption(option =>
      option.setName('membre')
        .setDescription('Le membre à bannir')
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName('raison')
        .setDescription('Raison du ban')
        .setRequired(false)
    ),
].map(command => command.toJSON());

// -------------------------------------------------------------
// 2. INITIALISATION & ENREGISTREMENT DES COMMANDES SLASH
// -------------------------------------------------------------
client.once(Events.ClientReady, async (readyClient) => {
  console.log(`✅ Connecté en tant que ${readyClient.user.tag} !`);

  const rest = new REST({ version: '10' }).setToken(TOKEN);
  try {
    await rest.put(
      Routes.applicationCommands(readyClient.user.id),
      { body: commands }
    );
    console.log('✅ Commandes Slash (y compris /mute) enregistrées avec succès !');
  } catch (error) {
    console.error('❌ Erreur lors de l\'enregistrement des commandes :', error);
  }
});

// -------------------------------------------------------------
// 3. AUTO-ROLE À L'ARRIVÉE DES NOUVEAUX ("Humain")
// -------------------------------------------------------------
client.on(Events.GuildMemberAdd, async (member) => {
  try {
    const role = member.guild.roles.cache.find(r => r.name === 'Humain');
    if (role) {
      await member.roles.add(role);
      console.log(`Rôle "Humain" attribué automatiquement à ${member.user.tag}`);
    }
  } catch (error) {
    console.error('Erreur lors de l\'attribution du rôle Humain :', error);
  }
});

// -------------------------------------------------------------
// 4. DISCUSSION IA DÉCONTRACTÉE, ACTIONS (SALON / RENOMMER) & !say
// -------------------------------------------------------------
client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot) return;

  // --- Commande !say originale ---
  if (message.author.id === OWNER_ID && message.content.startsWith('!say ')) {
    const textToSay = message.content.slice(5).trim();
    if (!textToSay) return;

    await message.delete().catch(() => {});
    const sentMessage = await message.channel.send(textToSay);

    if (textToSay.toLowerCase().includes('role') || textToSay.toLowerCase().includes('rôle')) {
      for (const emoji of Object.keys(REACTION_ROLES)) {
        await sentMessage.react(emoji).catch(err => console.error(`Erreur réaction ${emoji}:`, err));
      }
      console.log(`Copie cet ID dans ton code pour ROLES_MESSAGE_ID : ${sentMessage.id}`);
    }
    return;
