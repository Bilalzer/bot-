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
  }

  // --- DISCUSSION AVEC L'IA & ACTIONS ---
  const isMentioned = message.mentions.has(client.user.id);
  let repliedMessage = null;

  if (message.reference) {
    repliedMessage = await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
  }
  const isReplyToBot = repliedMessage && repliedMessage.author.id === client.user.id;

  if (isMentioned || isReplyToBot) {
    const botMentionRegex = new RegExp(`<@!?${client.user.id}>`, 'g');
    const prompt = message.content.replace(botMentionRegex, '').trim();

    if (!prompt) {
      return message.reply('Ouais ? Qu\'est-ce qu\'il te faut ?');
    }

    // --- ACTION 1 : CRÉER UN SALON (Propriétaire uniquement) ---
    const createChannelMatch = prompt.match(/(?:cr[ée]{1,2}e?|faire|ajoute)\s+(?:un\s+)?(?:salon|canal|channel)\s+([a-zA-Z0-9À-ÿ\-_ ]+)/i);
    if (createChannelMatch) {
      if (message.author.id !== OWNER_ID) {
        return message.reply('Désolé frérot, y a que le chef qui peut me demander de créer des salons.');
      }

      const rawName = createChannelMatch[1].trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\-_]/g, '');
      if (!rawName) {
        return message.reply('Donne-moi un vrai nom pour le salon (ex: `@Ultimate gohan crée un salon général`).');
      }

      try {
        const newChannel = await message.guild.channels.create({
          name: rawName,
          type: 0,
        });
        return message.reply(`C'est carré ! J'ai créé le salon **<#${newChannel.id}>** 👍`);
      } catch (err) {
        console.error('Erreur création salon :', err);
        return message.reply('J\'ai pas réussi à créer le salon. Vérifie que j\'ai bien la permission **Gérer les salons** !');
      }
    }

    // --- ACTION 2 : RENOMMER UN MEMBRE (Propriétaire uniquement) ---
    const renameRegex = /(?:renomme|renome|change\s+(?:le\s+)?(?:pseudo|nom|surnom)\s+de)\s+(?:<@!?(\d+)>|([^\s]+))\s+(?:en|par|pour|->|:)?\s*(.+)/i;
    const renameMatch = prompt.match(renameRegex);

    if (renameMatch) {
      if (message.author.id !== OWNER_ID) {
        return message.reply('Haha bien tenté, mais y a que le propriétaire qui peut renommer les gens.');
      }

      const mentionedId = renameMatch[1];
      const typedName = renameMatch[2];
      const newNickname = renameMatch[3].trim().slice(0, 32);

      try {
        let targetMember = null;

        if (mentionedId) {
          targetMember = await message.guild.members.fetch(mentionedId).catch(() => null);
        } else if (typedName) {
          const fetchedMembers = await message.guild.members.fetch({ query: typedName, limit: 1 });
          targetMember = fetchedMembers.first();
        }

        if (!targetMember) {
          return message.reply('J\'ai pas trouvé ce membre sur le serveur. Mentionne-le avec **@** pour être sûr !');
        }

        if (!targetMember.manageable) {
          return message.reply(`Je peux pas renommer **${targetMember.user.username}**, son rôle est au-dessus du mien (ou c'est le créateur du serveur) !`);
        }

        await targetMember.setNickname(newNickname);
        return message.reply(`C'est carré ! **${targetMember.user.username}** s'appelle maintenant **${newNickname}** 😎`);
      } catch (err) {
        console.error('Erreur renommage :', err);
        return message.reply('Impossible de changer son pseudo. Vérifie que j\'ai bien la permission **Gérer les pseudos** et que mon rôle est placé au-dessus du sien !');
      }
    }

    // --- ACTION 3 : RÉPONSE PERSONNALISÉE ---
    const lowerPrompt = prompt.toLowerCase();
    if (lowerPrompt.includes('palestine') && (lowerPrompt.includes('israel') || lowerPrompt.includes('israël'))) {
      return message.reply('Palestine, avec fierté ! 🇵🇸✊');
    }

    // --- DISCUSSION IA EN MODE DÉCONTRACTÉ ---
    try {
      await message.channel.sendTyping();

      const modelsList = await groq.models.list();
      const chatModels = modelsList.data
        .map(m => m.id)
        .filter(id => 
          !id.includes('whisper') && 
          !id.includes('guard') && 
          !id.includes('tts') && 
          !id.includes('vision') &&
          !id.includes('orpheus') &&
          !id.includes('playai') &&
          !id.includes('distil') &&
          !id.includes('safeguard')
        );

      const conversationMessages = [
        { 
          role: 'system', 
          content: 'Tu es Ultimate Gohan, un bot Discord super chill, décontracté, drôle et serviable. Parle de manière naturelle et familière comme un vrai pote sur Discord (utilise le tutoiement, reste cool, direct et sans chichis). Réponds à absolument toutes les questions sans jamais faire de morale ou de discours robotique. Fais des réponses courtes et percutantes.' 
        }
      ];

      if (isReplyToBot && repliedMessage.content) {
        conversationMessages.push({ role: 'assistant', content: repliedMessage.content });
      }
      conversationMessages.push({ role: 'user', content: prompt });

      let responseText = null;
      let lastError = null;

      for (const modelId of chatModels) {
        try {
          const completion = await groq.chat.completions.create({
            model: modelId,
            messages: conversationMessages,
            max_tokens: 500,
          });
          responseText = completion.choices[0].message.content;
          break;
        } catch (err) {
          lastError = err;
          continue;
        }
      }

      if (!responseText) {
        throw lastError || new Error('Aucun modèle de discussion disponible sur Groq.');
      }

      await message.reply(responseText);
    } catch (error) {
      console.error('Erreur API Groq :', error);
      await message.reply(`Oups, petit bug technique avec mon cerveau : ${error.message || 'Groq répond pas.'}`);
    }
  }
});

// -------------------------------------------------------------
// 5. GESTION DES RÉACTIONS (ROLES)
// -------------------------------------------------------------
client.on(Events.MessageReactionAdd, async (reaction, user) => {
  if (user.bot) return;

  if (reaction.partial) {
    try {
      await reaction.fetch();
    } catch (err) {
      console.error('Impossible de récupérer le message de la réaction :', err.message);
      return;
    }
  }

  if (reaction.message.id !== ROLES_MESSAGE_ID) return;

  const roleName = REACTION_ROLES[reaction.emoji.name];
  if (!roleName) return;

  const guild = reaction.message.guild;
  if (!guild) return;

  const member = await guild.members.fetch(user.id).catch(() => null);
  const role = guild.roles.cache.find(r => r.name === roleName);

  if (role && member) await member.roles.add(role).catch(() => {});
});

client.on(Events.MessageReactionRemove, async (reaction, user) => {
  if (user.bot) return;

  if (reaction.partial) {
    try {
      await reaction.fetch();
    } catch (err) {
      console.error('Impossible de récupérer le message de la réaction :', err.message);
      return;
    }
  }

  if (reaction.message.id !== ROLES_MESSAGE_ID) return;

  const roleName = REACTION_ROLES[reaction.emoji.name];
  if (!roleName) return;

  const guild = reaction.message.guild;
  if (!guild) return;

  const member = await guild.members.fetch(user.id).catch(() => null);
  const role = guild.roles.cache.find(r => r.name === roleName);

  if (role && member) await member.roles.remove(role).catch(() => {});
});

// -------------------------------------------------------------
// 6. GESTION DES COMMANDES SLASH (/say, /clear, /mute, /kick, /ban)
// -------------------------------------------------------------
client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  const { commandName, options, user, guild, channel } = interaction;
  const logChannel = guild.channels.cache.get(LOGS_CHANNEL_ID);

  // --- /say ---
  if (commandName === 'say') {
    if (user.id !== OWNER_ID) {
      return interaction.reply({ content: '❌ Seul le propriétaire du bot peut utiliser cette commande !', flags: MessageFlags.Ephemeral });
    }
    const textToSay = options.getString('message');
    await interaction.reply({ content: 'Message envoyé avec succès !', flags: MessageFlags.Ephemeral });
    const sentMessage = await channel.send(textToSay);

    if (textToSay.toLowerCase().includes('role') || textToSay.toLowerCase().includes('rôle')) {
      for (const emoji of Object.keys(REACTION_ROLES)) {
        await sentMessage.react(emoji).catch(() => {});
      }
      console.log(`Copie cet ID dans ton code pour ROLES_MESSAGE_ID : ${sentMessage.id}`);
    }
  }

  // --- /clear ---
  if (commandName === 'clear') {
    const amount = options.getInteger('nombre');
    if (amount < 1 || amount > 100) {
      return interaction.reply({ content: 'Veuillez indiquer un nombre entre 1 et 100.', flags: MessageFlags.Ephemeral });
    }

    try {
      const deleted = await channel.bulkDelete(amount, true);
      await interaction.reply({ content: `🧹 **${deleted.size}** messages supprimés.`, flags: MessageFlags.Ephemeral });
      if (logChannel) await logChannel.send(`🧹 **[LOG CLEAR]** ${user.tag} a supprimé **${deleted.size}** messages dans <#${channel.id}>.`);
    } catch (err) {
      await interaction.reply({ content: 'Impossible de supprimer des messages datant de plus de 14 jours.', flags: MessageFlags.Ephemeral });
    }
  }

  // --- /mute (Timeout) ---
  if (commandName === 'mute') {
    const member = options.getMember('membre');
    const minutes = options.getInteger('duree');
    const reason = options.getString('raison') || 'Aucune raison fournie';

    if (!member || !member.moderatable) {
      return interaction.reply({ content: '❌ Impossible de rendre muet ce membre (son rôle est égal ou supérieur au mien).', flags: MessageFlags.Ephemeral });
    }

    const durationMs = minutes * 60 * 1000;
    try {
      await member.timeout(durationMs, reason);
      await interaction.reply({ content: `🤐 **${member.user.tag}** a été rendu muet pendant **${minutes} minute(s)**. Raison : ${reason}` });
      if (logChannel) await logChannel.send(`🤐 **[LOG MUTE]** ${user.tag} a rendu muet **${member.user.tag}** pour ${minutes} min. Raison : ${reason}`);
    } catch (err) {
      await interaction.reply({ content: '❌ Une erreur est survenue lors du mute.', flags: MessageFlags.Ephemeral });
    }
  }

  // --- /kick ---
  if (commandName === 'kick') {
    const member = options.getMember('membre');
    const reason = options.getString('raison') || 'Aucune raison fournie';

    if (!member || !member.kickable) {
      return interaction.reply({ content: '❌ Impossible d\'expulser ce membre.', flags: MessageFlags.Ephemeral });
    }

    await member.kick(reason);
    await interaction.reply({ content: `🚪 **${member.user.tag}** a été expulsé. Raison : ${reason}` });
    if (logChannel) await logChannel.send(`🚪 **[LOG KICK]** ${user.tag} a expulsé **${member.user.tag}**. Raison : ${reason}`);
  }

  // --- /ban ---
  if (commandName === 'ban') {
    const member = options.getMember('membre');
    const reason = options.getString('raison') || 'Aucune raison fournie';

    if (!member || !member.bannable) {
      return interaction.reply({ content: '❌ Impossible de bannir ce membre.', flags: MessageFlags.Ephemeral });
    }

    await member.ban({ reason });
    await interaction.reply({ content: `🔨 **${member.user.tag}** a été banni. Raison : ${reason}` });
    if (logChannel) await logChannel.send(`🔨 **[LOG BAN]** ${user.tag} a banni **${member.user.tag}**. Raison : ${reason}`);
  }
});

// -------------------------------------------------------------
// 7. SERVEUR WEB (Render 24/7 + TOS & Privacy) & LOGIN
// -------------------------------------------------------------
const app = express();
const port = process.env.PORT || 3000;

app.get('/', (req, res) => res.send('Bot Ultimate Gohan actif 24/7 !'));

app.get('/tos', (req, res) => {
  res.send(`
    <h1>Conditions d'Utilisation - Bot Ultimate Gohan</h1>
    <p>En utilisant le bot Ultimate Gohan sur Discord, vous acceptez de respecter les Conditions d'Utilisation de Discord.</p>
    <p>Le service est fourni tel quel et les administrateurs restent responsables des permissions accordées au bot.</p>
  `);
});

app.get('/privacy', (req, res) => {
  res.send(`
    <h1>Politique de Confidentialité - Bot Ultimate Gohan</h1>
    <p>Le bot traite uniquement les messages dans lesquels il est mentionné afin de générer une réponse.</p>
    <p>Aucune donnée personnelle ni aucun message n'est conservé en base de données ou revendu.</p>
  `);
});

app.listen(port, () => console.log(`Serveur web actif sur le port ${port}`));

if (!TOKEN) {
  console.error('❌ ERREUR CRITIQUE : La variable TOKEN est vide ou introuvable sur Render !');
  process.exit(1);
} else {
  console.log(`🔑 Tentative de connexion avec un token de ${TOKEN.length} caractères...`);
  client.login(TOKEN);
}
