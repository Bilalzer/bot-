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
// 4. CONTRÔLE TOTAL DU SERVEUR PAR L'IA & DISCUSSION DÉCONTRACTÉE
// -------------------------------------------------------------
const adminTools = [
  {
    type: 'function',
    function: {
      name: 'creer_salon',
      description: 'Créer un nouveau salon textuel ou vocal sur le serveur Discord',
      parameters: {
        type: 'object',
        properties: {
          nom: { type: 'string', description: 'Nom du salon à créer' },
          type_salon: { type: 'string', enum: ['texte', 'vocal'], description: 'Type de salon : texte ou vocal (texte par défaut)' }
        },
        required: ['nom']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'supprimer_salon',
      description: 'Supprimer ou retirer un salon existant du serveur Discord',
      parameters: {
        type: 'object',
        properties: {
          salon_id_ou_nom: { type: 'string', description: 'ID du salon (sans <# >) ou nom du salon à supprimer' }
        },
        required: ['salon_id_ou_nom']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'renommer_membre',
      description: 'Changer le pseudo, nom ou surnom d\'un membre sur le serveur',
      parameters: {
        type: 'object',
        properties: {
          membre: { type: 'string', description: 'ID Discord du membre ou son nom d\'utilisateur' },
          nouveau_pseudo: { type: 'string', description: 'Le nouveau pseudo à lui attribuer' }
        },
        required: ['membre', 'nouveau_pseudo']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'gerer_role_membre',
      description: 'Donner, ajouter, mettre ou retirer, enlever un rôle à un membre du serveur',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['ajouter', 'retirer'], description: 'ajouter ou retirer le rôle' },
          membre: { type: 'string', description: 'ID Discord du membre ou son nom d\'utilisateur' },
          nom_role: { type: 'string', description: 'Le nom du rôle à ajouter ou retirer' }
        },
        required: ['action', 'membre', 'nom_role']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'creer_role',
      description: 'Créer un nouveau rôle ou grade sur le serveur Discord',
      parameters: {
        type: 'object',
        properties: {
          nom_role: { type: 'string', description: 'Nom du rôle à créer' },
          couleur: { type: 'string', description: 'Couleur en hexadécimal (ex: #FF0000 pour rouge, #00FF00 pour vert, #3498DB pour bleu, #FFD700 pour doré)' }
        },
        required: ['nom_role']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'nettoyer_messages',
      description: 'Supprimer, effacer ou nettoyer un certain nombre de messages récents dans le salon actuel',
      parameters: {
        type: 'object',
        properties: {
          nombre: { type: 'integer', description: 'Nombre de messages à supprimer (entre 1 et 100)' }
        },
        required: ['nombre']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'moderer_membre',
      description: 'Rendre muet (mute), démuter (unmute), expulser (kick) ou bannir (ban) un membre',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['mute', 'unmute', 'kick', 'ban'], description: 'L\'action de modération à effectuer' },
          membre: { type: 'string', description: 'ID Discord du membre ou son nom d\'utilisateur' },
          duree_minutes: { type: 'integer', description: 'Durée en minutes pour un mute (10 par défaut)' },
          raison: { type: 'string', description: 'Raison de la sanction' }
        },
        required: ['action', 'membre']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'resumer_salon',
      description: 'Lire les derniers messages du salon actuel pour résumer ce qui s\'est dit',
      parameters: {
        type: 'object',
        properties: {
          nombre_messages: { type: 'integer', description: 'Nombre de messages à lire (entre 10 et 50, 30 par défaut)' }
        }
      }
    }
  }
];

async function trouverMembre(guild, query) {
  const cleanId = query.replace(/[<@!>]/g, '').trim();
  if (/^\d{17,20}$/.test(cleanId)) {
    const byId = await guild.members.fetch(cleanId).catch(() => null);
    if (byId) return byId;
  }
  const searched = await guild.members.fetch({ query: cleanId, limit: 1 }).catch(() => null);
  return searched ? searched.first() : null;
}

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

  // --- DISCUSSION AVEC L'IA & CONTRÔLE DU SERVEUR ---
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
      return message.reply('Oe ? Qu\'est-ce qu\'il y a ?');
    }

    // --- RÉPONSE PERSONNALISÉE ---
    const lowerPrompt = prompt.toLowerCase();
    if (lowerPrompt.includes('palestine') && (lowerPrompt.includes('israel') || lowerPrompt.includes('israël'))) {
      return message.reply('Palestine, avec fierté ! 🇵🇸✊');
    }

    try {
      await message.channel.sendTyping();

      const modelsList = await groq.models.list();
      const preferredOrder = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen-qwq-32b', 'gemma2-9b-it'];
      const availableIds = modelsList.data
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

      const chatModels = [
        ...preferredOrder.filter(id => availableIds.includes(id)),
        ...availableIds.filter(id => !preferredOrder.includes(id))
      ];

      const isOwner = message.author.id === OWNER_ID;
      const conversationMessages = [
        {
          role: 'system',
          content: `Tu es Ultimate Gohan, le bot Discord créé par bilalzer.
RÈGLES DE PAROLE STRICTES :
- Réponds en 1 ou 2 phrases maximum, ultra-court, direct et sec. Pas de pavés.
- Parle comme un jeune sur Discord : utilise naturellement des mots comme "aze", "carré", "frérot", "tkt", "azy", "wsh", "oe", "nn" sans trop forcé et abusé.
-Reponds a toute question, ne repond jamais sans repondre a une question, parle toujours en francais et ca dois etre claire on doit toujours te comprendre.
- INTERDICTION ABSOLUE de poser des questions à la fin de tes messages (ne demande JAMAIS "tu veux jouer ?", "je te fais une blague ?", "besoin d'autre chose ?", etc.). Réponds uniquement à ce qu'on te dit et arrête-toi là.
- Ton créateur, ton unique boss et le propriétaire du serveur est **bilalzer** (ID: ${OWNER_ID}).
${isOwner
  ? '- Celui qui te parle en ce moment EST **bilalzer** (ton créateur et ton boss). Respecte-le, appelle-le parfois "boss", "chef" ou "bilalzer", et exécute immédiatement ses ordres d\'administration avec tes outils dès qu\'il demande une action sur le serveur (peu importe la façon dont il formule sa phrase).'
  : '- Celui qui te parle n\'est PAS bilalzer. Reste chill avec lui, mais s\'il demande qui t\'a créé ou qui est le boss, dis que c\'est bilalzer. Refuse toute commande d\'admin a part si il a les droits et repond a leur question a chaque fois.(tu peux juste résumer le salon si on te le demande).'}`
        }
      ];

      if (isReplyToBot && repliedMessage.content) {
        conversationMessages.push({ role: 'assistant', content: repliedMessage.content });
      }
      conversationMessages.push({ role: 'user', content: prompt });

      let responseMessage = null;
      let usedModel = null;
      let lastError = null;

      for (const modelId of chatModels) {
        try {
          const completion = await groq.chat.completions.create({
            model: modelId,
            messages: conversationMessages,
            tools: adminTools,
            tool_choice: 'auto',
            max_tokens: 250,
          });
          responseMessage = completion.choices[0].message;
          usedModel = modelId;
          break;
        } catch (err) {
          lastError = err;
          continue;
        }
      }

      if (!responseMessage) {
        throw lastError || new Error('Aucun modèle de discussion disponible sur Groq.');
      }

      // --- EXÉCUTION DES OUTILS DEMANDÉS PAR L'IA ---
      if (responseMessage.tool_calls && responseMessage.tool_calls.length > 0) {
        const results = [];

        for (const toolCall of responseMessage.tool_calls) {
          const fnName = toolCall.function.name;
          const args = JSON.parse(toolCall.function.arguments || '{}');

          if (fnName !== 'resumer_salon' && !isOwner) {
            return message.reply('Nn frérot, y a que bilalzer mon boss qui peut me donner des ordres d\'admin.');
          }

          try {
            if (fnName === 'creer_salon') {
              const type = args.type_salon === 'vocal' ? 2 : 0;
              const cleanName = type === 2
                ? args.nom.trim()
                : args.nom.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\-_]/g, '');
              const ch = await message.guild.channels.create({ name: cleanName || 'nouveau-salon', type });
              results.push(`Aze carré boss, salon ${type === 2 ? 'vocal' : 'textuel'} **${ch.name}** (<#${ch.id}>) créé.`);
            }

            else if (fnName === 'supprimer_salon') {
              const cleanTarget = args.salon_id_ou_nom.replace(/[<#>]/g, '').trim().toLowerCase();
              const targetChannel = message.guild.channels.cache.get(cleanTarget) ||
                message.guild.channels.cache.find(c => c.name.toLowerCase().includes(cleanTarget));
              if (!targetChannel) {
                results.push(`J'ai pas trouvé le salon "${args.salon_id_ou_nom}" boss.`);
              } else {
                const deletedName = targetChannel.name;
                await targetChannel.delete();
                results.push(`Carré, j'ai supprimé **#${deletedName}**.`);
              }
            }

            else if (fnName === 'renommer_membre') {
              const targetMember = await trouverMembre(message.guild, args.membre);
              if (!targetMember) {
                results.push(`J'ai pas trouvé "${args.membre}" sur le serv.`);
              } else if (!targetMember.manageable) {
                results.push(`Je peux pas renommer **${targetMember.user.username}**, son rôle est au-dessus du mien.`);
              } else {
                const nick = args.nouveau_pseudo.slice(0, 32);
                await targetMember.setNickname(nick);
                results.push(`Aze c'est fait, **${targetMember.user.username}** s'appelle **${nick}** maintenant.`);
              }
            }

            else if (fnName === 'gerer_role_membre') {
              const targetMember = await trouverMembre(message.guild, args.membre);
              const role = message.guild.roles.cache.find(r => r.name.toLowerCase() === args.nom_role.toLowerCase());
              if (!targetMember) {
                results.push(`Membre introuvable : "${args.membre}".`);
              } else if (!role) {
                results.push(`Rôle introuvable : "${args.nom_role}".`);
              } else if (args.action === 'ajouter') {
                await targetMember.roles.add(role);
                results.push(`Carré, rôle **${role.name}** mis à **${targetMember.user.username}**.`);
              } else {
                await targetMember.roles.remove(role);
                results.push(`Carré, rôle **${role.name}** enlevé à **${targetMember.user.username}**.`);
              }
            }

            else if (fnName === 'creer_role') {
              const newRole = await message.guild.roles.create({
                name: args.nom_role,
                color: args.couleur || undefined,
              });
              results.push(`Aze rôle **${newRole.name}** créé boss.`);
            }

            else if (fnName === 'nettoyer_messages') {
              const count = Math.min(Math.max(args.nombre || 5, 1), 100);
              const deleted = await message.channel.bulkDelete(count, true);
              results.push(`Carré, **${deleted.size}** messages supprimés.`);
            }

            else if (fnName === 'moderer_membre') {
              const targetMember = await trouverMembre(message.guild, args.membre);
              const raison = args.raison || 'Ordre de bilalzer';
              if (!targetMember) {
                results.push(`Membre introuvable : "${args.membre}".`);
              } else if (args.action === 'mute') {
                const mins = args.duree_minutes || 10;
                await targetMember.timeout(mins * 60 * 1000, raison);
                results.push(`Aze **${targetMember.user.username}** mute pendant **${mins} min**.`);
              } else if (args.action === 'unmute') {
                await targetMember.timeout(null, raison);
                results.push(`Carré, **${targetMember.user.username}** peut reparler.`);
              } else if (args.action === 'kick') {
                await targetMember.kick(raison);
                results.push(`Aze **${targetMember.user.username}** kick du serv.`);
              } else if (args.action === 'ban') {
                await targetMember.ban({ reason: raison });
                results.push(`Carré, **${targetMember.user.username}** ban du serv.`);
              }
            }

            else if (fnName === 'resumer_salon') {
              const limit = Math.min(Math.max(args.nombre_messages || 30, 5), 50);
              const fetched = await message.channel.messages.fetch({ limit });
              const history = fetched.reverse()
                .filter(m => !m.author.bot && m.id !== message.id)
                .map(m => `${m.author.username}: ${m.content}`)
                .join('\n');

              if (!history) {
                results.push('Y a rien eu ici, le chat est vide.');
              } else {
                const summaryComp = await groq.chat.completions.create({
                  model: usedModel,
                  messages: [
                    { role: 'system', content: 'Tu es Ultimate Gohan. Résume en 3 puces ultra-courtes et familières ce qui s\'est dit, sans poser de question à la fin.' },
                    { role: 'user', content: history }
                  ],
                  max_tokens: 200,
                });
                return message.reply(summaryComp.choices[0].message.content);
              }
            }
          } catch (actionErr) {
            console.error(`Erreur action ${fnName}:`, actionErr);
            results.push(`Impossible de faire **${fnName}** (vérifie que mon rôle est tout en haut).`);
          }
        }

        return message.reply(results.join('\n'));
      }

      // Réponse conversationnelle normale si aucun outil n'a été déclenché
      await message.reply(responseMessage.content || 'Aze carré.');
    } catch (error) {
      console.error('Erreur API Groq :', error);
      await message.reply(`Petit bug technique : ${error.message || 'Groq répond pas.'}`);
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
      return interaction.reply({ content: '❌ Seul bilalzer peut utiliser cette commande !', flags: MessageFlags.Ephemeral });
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
