const { Client, GatewayIntentBits, Events, Partials, REST, Routes, SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { joinVoiceChannel, createAudioPlayer, createAudioResource, AudioPlayerStatus, EndBehaviorType, getVoiceConnection } = require('@discordjs/voice');
const prism = require('prism-media');
const googleTTS = require('google-tts-api');
const express = require('express');
const Groq = require('groq-sdk');
const fs = require('fs');
const path = require('path');

// ⚠️ Variables de configuration sécurisées
const TOKEN = process.env.TOKEN ? process.env.TOKEN.trim() : undefined;
const GROQ_API_KEY = process.env.GROQ_API_KEY ? process.env.GROQ_API_KEY.trim() : undefined;

const OWNER_ID = '710969639974207630';
const ROLES_MESSAGE_ID = 'ID_DU_MESSAGE_ICI';
const LOGS_CHANNEL_ID = 'ID_DU_SALON_LOGS_ICI';

const groq = new Groq({ apiKey: GROQ_API_KEY });

const REACTION_ROLES = {
  '💎': 'Diamant',
  '🟢': 'Émeraude',
  '🔵': 'Platine',
  '🥇': 'Gold',
  '🥈': 'Silver',
  '🥉': 'Bronze',
  '⚫': 'Iron',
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
    GatewayIntentBits.GuildVoiceStates,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction],
});

// -------------------------------------------------------------
// 1. DÉFINITION DES COMMANDES SLASH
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
    .addUserOption(option => option.setName('membre').setDescription('Le membre à rendre muet').setRequired(true))
    .addIntegerOption(option => option.setName('duree').setDescription('Durée du mute en minutes').setRequired(true))
    .addStringOption(option => option.setName('raison').setDescription('Raison du mute').setRequired(false)),
  new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Expulser un membre du serveur')
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
    .addUserOption(option => option.setName('membre').setDescription('Le membre à expulser').setRequired(true))
    .addStringOption(option => option.setName('raison').setDescription('Raison de l\'expulsion').setRequired(false)),
  new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Bannir un membre du serveur')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addUserOption(option => option.setName('membre').setDescription('Le membre à bannir').setRequired(true))
    .addStringOption(option => option.setName('raison').setDescription('Raison du ban').setRequired(false)),
].map(command => command.toJSON());

// -------------------------------------------------------------
// 2. INITIALISATION & ENREGISTREMENT DES COMMANDES SLASH
// -------------------------------------------------------------
client.once(Events.ClientReady, async (readyClient) => {
  console.log(`✅ Connecté en tant que ${readyClient.user.tag} !`);
  const rest = new REST({ version: '10' }).setToken(TOKEN);
  try {
    await rest.put(Routes.applicationCommands(readyClient.user.id), { body: commands });
    console.log('✅ Commandes Slash enregistrées avec succès !');
  } catch (error) {
    console.error('❌ Erreur enregistrement commandes :', error);
  }
});

// -------------------------------------------------------------
// 3. AUTO-ROLE À L'ARRIVÉE ("Humain")
// -------------------------------------------------------------
client.on(Events.GuildMemberAdd, async (member) => {
  try {
    const role = member.guild.roles.cache.find(r => r.name === 'Humain');
    if (role) await member.roles.add(role);
  } catch (error) {
    console.error('Erreur attribution rôle Humain :', error);
  }
});

// -------------------------------------------------------------
// 4. DÉTECTION AUTOMATIQUE DES MODÈLES GROQ & MOTEUR VOCAL
// -------------------------------------------------------------
const ffmpegPath = require('ffmpeg-static');
if (ffmpegPath) {
  process.env.FFMPEG_PATH = ffmpegPath;
}

async function getAvailableChatModels() {
  const modelsList = await groq.models.list();
  return modelsList.data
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
}

const activeSpeakers = new Set();
let isBotSpeaking = false;

function createWavBuffer(pcmBuffer) {
  const wavHeader = Buffer.alloc(44);
  const sampleRate = 48000;
  const numChannels = 2;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;

  wavHeader.write('RIFF', 0);
  wavHeader.writeUInt32LE(36 + dataSize, 4);
  wavHeader.write('WAVE', 8);
  wavHeader.write('fmt ', 12);
  wavHeader.writeUInt32LE(16, 16);
  wavHeader.writeUInt16LE(1, 20);
  wavHeader.writeUInt16LE(numChannels, 22);
  wavHeader.writeUInt32LE(sampleRate, 24);
  wavHeader.writeUInt32LE(byteRate, 28);
  wavHeader.writeUInt16LE(blockAlign, 32);
  wavHeader.writeUInt16LE(bitsPerSample, 34);
  wavHeader.write('data', 36);
  wavHeader.writeUInt32LE(dataSize, 40);

  return Buffer.concat([wavHeader, pcmBuffer]);
}

async function parlerEnVocal(connection, texte) {
  try {
    isBotSpeaking = true;
    console.log(`🔊 Préparation TTS : "${texte}"`);
    const urls = googleTTS.getAllAudioUrls(texte, {
      lang: 'fr',
      slow: false,
      host: 'https://translate.google.com',
    });

    const player = createAudioPlayer();
    connection.subscribe(player);

    for (const item of urls) {
      await new Promise((resolve) => {
        const resource = createAudioResource(item.url);
        player.play(resource);
        player.once(AudioPlayerStatus.Idle, resolve);
        player.once('error', (err) => {
          console.error('❌ Erreur lecture TTS :', err);
          resolve();
        });
      });
    }
    console.log('✅ Lecture TTS terminée.');
  } catch (err) {
    console.error('❌ Erreur parlerEnVocal :', err);
  } finally {
    setTimeout(() => { isBotSpeaking = false; }, 500);
  }
}

async function repondreVocalement(promptTexte) {
  const models = await getAvailableChatModels();
  for (const modelId of models) {
    try {
      const completion = await groq.chat.completions.create({
        model: modelId,
        messages: [
          {
            role: 'system',
            content: `Tu es Ultimate Gohan, le bot Discord créé par bilalzer.
RÈGLES DE PAROLE STRICTES :
- Réponds en 1 ou 2 phrases maximum, ultra-court, direct et sec. Pas de pavés.
- Parle comme un jeune sur Discord : utilise naturellement des mots comme "aze", "carré", "frérot", "tkt", "azy", "wsh", "oe", "nn" sans trop forcer et abuser.
- Réponds à toute question, ne réponds jamais sans répondre à une question, parle toujours en français et ça doit être clair on doit toujours te comprendre.
- INTERDICTION ABSOLUE de poser des questions à la fin de tes messages. Réponds uniquement à ce qu'on te dit et arrête-toi là.
- Ne mets JAMAIS d'emojis ni de symboles spéciaux car ton texte est lu à voix haute par un synthétiseur vocal.
- Celui qui te parle en ce moment EST bilalzer (ton créateur et ton boss).`
          },
          { role: 'user', content: promptTexte }
        ],
        max_tokens: 150,
      });
      return completion.choices[0].message.content.replace(/[*_~`#]/g, '').trim();
    } catch {
      continue;
    }
  }
  return 'Petit bug technique avec mon cerveau boss.';
}

function ecouterSalonVocal(connection) {
  const receiver = connection.receiver;
  console.log('👂 Écoute vocale activée dans le salon.');

  connection.on('stateChange', (oldState, newState) => {
    console.log(`🔄 État vocal : ${oldState.status} -> ${newState.status}`);
  });

  receiver.speaking.on('start', (userId) => {
    if (userId !== OWNER_ID || isBotSpeaking || activeSpeakers.has(userId)) return;

    console.log('🎙️ Bilalzer commence à parler...');
    activeSpeakers.add(userId);

    const audioStream = receiver.subscribe(userId, {
      end: {
        behavior: EndBehaviorType.AfterSilence,
        duration: 1200,
      },
    });

    const opusDecoder = new prism.opus.Decoder({ rate: 48000, channels: 2, frameSize: 960 });
    const chunks = [];

    audioStream.on('error', (err) => console.error('❌ Erreur audioStream :', err));
    opusDecoder.on('error', (err) => {
      console.error('❌ Erreur décodeur Opus :', err);
      activeSpeakers.delete(userId);
    });

    audioStream.pipe(opusDecoder);

    opusDecoder.on('data', (chunk) => {
      chunks.push(chunk);
    });

    opusDecoder.on('end', async () => {
      activeSpeakers.delete(userId);
      const pcmBuffer = Buffer.concat(chunks);
      console.log(`📦 Fin de parole, taille reçue : ${pcmBuffer.length} octets`);

      if (pcmBuffer.length < 50000) return;

      const tempFile = path.join('/tmp', `voice_${Date.now()}.wav`);
      try {
        fs.writeFileSync(tempFile, createWavBuffer(pcmBuffer));

        const modelsList = await groq.models.list();
        const whisperModel = modelsList.data.map(m => m.id).find(id => id.includes('whisper')) || 'whisper-large-v3-turbo';

        const transcription = await groq.audio.transcriptions.create({
          file: fs.createReadStream(tempFile),
          model: whisperModel,
          language: 'fr',
        });

        const texteEntendu = transcription.text ? transcription.text.trim() : '';
        console.log(`🎙️ Entendu : "${texteEntendu}"`);

        if (!texteEntendu || texteEntendu.length < 2) return;

        const reponse = await repondreVocalement(texteEntendu);
        console.log(`💬 Réponse IA : "${reponse}"`);

        await parlerEnVocal(connection, reponse);
      } catch (err) {
        console.error('❌ Erreur traitement vocal :', err);
      } finally {
        if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
      }
    });
  });
}
// -------------------------------------------------------------
// 5. CONTRÔLE TOTAL DU SERVEUR PAR L'IA & DISCUSSION TEXTE
// -------------------------------------------------------------
const adminTools = [
  {
    type: 'function',
    function: {
      name: 'rejoindre_vocal',
      description: 'Rejoindre le salon vocal où se trouve actuellement le propriétaire pour discuter à voix haute',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'quitter_vocal',
      description: 'Quitter ou se déconnecter du salon vocal actuel',
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'creer_salon',
      description: 'Créer un nouveau salon textuel ou vocal sur le serveur Discord',
      parameters: {
        type: 'object',
        properties: {
          nom: { type: 'string', description: 'Nom du salon à créer' },
          type_salon: { type: 'string', enum: ['texte', 'vocal'], description: 'Type de salon : texte ou vocal' }
        },
        required: ['nom']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'supprimer_salon',
      description: 'Supprimer un salon existant du serveur Discord',
      parameters: {
        type: 'object',
        properties: {
          salon_id_ou_nom: { type: 'string', description: 'ID ou nom du salon à supprimer' }
        },
        required: ['salon_id_ou_nom']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'renommer_membre',
      description: 'Changer le pseudo d\'un membre sur le serveur',
      parameters: {
        type: 'object',
        properties: {
          membre: { type: 'string', description: 'ID Discord du membre ou son nom d\'utilisateur' },
          nouveau_pseudo: { type: 'string', description: 'Le nouveau pseudo' }
        },
        required: ['membre', 'nouveau_pseudo']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'gerer_role_membre',
      description: 'Ajouter ou retirer un rôle à un membre du serveur',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['ajouter', 'retirer'] },
          membre: { type: 'string' },
          nom_role: { type: 'string' }
        },
        required: ['action', 'membre', 'nom_role']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'creer_role',
      description: 'Créer un nouveau rôle sur le serveur Discord',
      parameters: {
        type: 'object',
        properties: {
          nom_role: { type: 'string' },
          couleur: { type: 'string' }
        },
        required: ['nom_role']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'nettoyer_messages',
      description: 'Supprimer un certain nombre de messages récents dans le salon actuel',
      parameters: {
        type: 'object',
        properties: {
          nombre: { type: 'integer' }
        },
        required: ['nombre']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'moderer_membre',
      description: 'Mute, unmute, kick ou ban un membre',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['mute', 'unmute', 'kick', 'ban'] },
          membre: { type: 'string' },
          duree_minutes: { type: 'integer' },
          raison: { type: 'string' }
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
          nombre_messages: { type: 'integer' }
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

  if (message.author.id === OWNER_ID && message.content.startsWith('!say ')) {
    const textToSay = message.content.slice(5).trim();
    if (!textToSay) return;
    await message.delete().catch(() => {});
    const sentMessage = await message.channel.send(textToSay);
    if (textToSay.toLowerCase().includes('role') || textToSay.toLowerCase().includes('rôle')) {
      for (const emoji of Object.keys(REACTION_ROLES)) {
        await sentMessage.react(emoji).catch(() => {});
      }
      console.log(`Copie cet ID dans ton code pour ROLES_MESSAGE_ID : ${sentMessage.id}`);
    }
    return;
  }

  const isMentioned = message.mentions.has(client.user.id);
  let repliedMessage = null;
  if (message.reference) {
    repliedMessage = await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
  }
  const isReplyToBot = repliedMessage && repliedMessage.author.id === client.user.id;

  if (isMentioned || isReplyToBot) {
    const botMentionRegex = new RegExp(`<@!?${client.user.id}>`, 'g');
    const prompt = message.content.replace(botMentionRegex, '').trim();

    if (!prompt) return message.reply('Oe ? Qu\'est-ce qu\'il y a ?');

    const lowerPrompt = prompt.toLowerCase();
    if (lowerPrompt.includes('palestine') && (lowerPrompt.includes('israel') || lowerPrompt.includes('israël'))) {
      return message.reply('Palestine, avec fierté ! 🇵🇸✊');
    }

    try {
      await message.channel.sendTyping();

      const isOwner = message.author.id === OWNER_ID;
      const hasAdminRights = isOwner || Boolean(message.member?.permissions?.has(PermissionFlagsBits.Administrator));

      const conversationMessages = [
        {
          role: 'system',
          content: `Tu es Ultimate Gohan, le bot Discord créé par bilalzer.
RÈGLES DE PAROLE STRICTES :
- Réponds en 1 ou 2 phrases maximum, ultra-court, direct et sec. Pas de pavés.
- Parle comme un jeune sur Discord : utilise naturellement des mots comme "aze", "carré", "frérot", "tkt", "azy", "wsh", "oe", "nn" sans trop forcer et abuser.
- Réponds à toute question, ne réponds jamais sans répondre à une question, parle toujours en français et ça doit être clair on doit toujours te comprendre.
- INTERDICTION ABSOLUE de poser des questions à la fin de tes messages (ne demande JAMAIS "tu veux jouer ?", "je te fais une blague ?", "besoin d'autre chose ?", etc.). Réponds uniquement à ce qu'on te dit et arrête-toi là.
- Ton créateur, ton unique boss et le propriétaire du serveur est **bilalzer** (ID: ${OWNER_ID}).
${isOwner
  ? '- Celui qui te parle en ce moment EST **bilalzer** (ton créateur et ton boss). Respecte-le, appelle-le parfois "boss", "chef" ou "bilalzer", et exécute immédiatement ses ordres d\'administration avec tes outils dès qu\'il demande une action sur le serveur (peu importe la façon dont il formule sa phrase).'
  : '- Celui qui te parle n\'est PAS bilalzer. Reste chill avec lui, mais s\'il demande qui t\'a créé ou qui est le boss, dis que c\'est bilalzer. Refuse toute commande d\'admin à part s\'il a les droits et réponds à leur question à chaque fois (tu peux juste résumer le salon si on te le demande).'}`
        }
      ];

      if (isReplyToBot && repliedMessage.content) {
        conversationMessages.push({ role: 'assistant', content: repliedMessage.content });
      }
      conversationMessages.push({ role: 'user', content: prompt });

      const chatModels = await getAvailableChatModels();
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
            max_tokens: 200,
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
        throw lastError || new Error('Aucun modèle disponible sur Groq.');
      }

      if (responseMessage.tool_calls && responseMessage.tool_calls.length > 0) {
        const results = [];

        for (const toolCall of responseMessage.tool_calls) {
          const fnName = toolCall.function.name;
          const args = JSON.parse(toolCall.function.arguments || '{}');

          if (fnName !== 'resumer_salon' && !hasAdminRights) {
            return message.reply('Nn frérot, t\'as pas les droits d\'admin et y a que bilalzer mon boss qui décide.');
          }

          try {
            if (fnName === 'rejoindre_vocal') {
              const voiceChannel = message.member?.voice?.channel;
              if (!voiceChannel) {
                results.push('Connecte-toi d\'abord dans un salon vocal boss.');
              } else {
                const connection = joinVoiceChannel({
                  channelId: voiceChannel.id,
                  guildId: message.guild.id,
                  adapterCreator: message.guild.voiceAdapterCreator,
                  selfDeaf: false,
                  selfMute: false,
                });
                ecouterSalonVocal(connection);
                await parlerEnVocal(connection, 'Aze carré boss, je t\'écoute.');
                results.push(`Aze j'ai rejoint **${voiceChannel.name}**, parle au micro je t'écoute.`);
              }
            }

            else if (fnName === 'quitter_vocal') {
              const connection = getVoiceConnection(message.guild.id);
              if (!connection) {
                results.push('Je suis même pas en vocal.');
              } else {
                connection.destroy();
                results.push('Carré, j\'ai quitté le vocal.');
              }
            }

            else if (fnName === 'creer_salon') {
              const type = args.type_salon === 'vocal' ? 2 : 0;
              const cleanName = type === 2
                ? args.nom.trim()
                : args.nom.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\-_]/g, '');
              const ch = await message.guild.channels.create({ name: cleanName || 'nouveau-salon', type });
              results.push(`Aze carré, salon **${ch.name}** (<#${ch.id}>) créé.`);
            }

            else if (fnName === 'supprimer_salon') {
              const cleanTarget = args.salon_id_ou_nom.replace(/[<#>]/g, '').trim().toLowerCase();
              const targetChannel = message.guild.channels.cache.get(cleanTarget) ||
                message.guild.channels.cache.find(c => c.name.toLowerCase().includes(cleanTarget));
              if (!targetChannel) {
                results.push(`J'ai pas trouvé le salon "${args.salon_id_ou_nom}".`);
              } else {
                const deletedName = targetChannel.name;
                await targetChannel.delete();
                results.push(`Carré, j'ai supprimé **#${deletedName}**.`);
              }
            }

            else if (fnName === 'renommer_membre') {
              const targetMember = await trouverMembre(message.guild, args.membre);
              if (!targetMember) {
                results.push(`J'ai pas trouvé "${args.membre}".`);
              } else if (!targetMember.manageable) {
                results.push(`Je peux pas renommer **${targetMember.user.username}**.`);
              } else {
                const nick = args.nouveau_pseudo.slice(0, 32);
                await targetMember.setNickname(nick);
                results.push(`Aze **${targetMember.user.username}** s'appelle **${nick}** maintenant.`);
              }
            }

            else if (fnName === 'gerer_role_membre') {
              const targetMember = await trouverMembre(message.guild, args.membre);
              const role = message.guild.roles.cache.find(r => r.name.toLowerCase() === args.nom_role.toLowerCase());
              if (!targetMember || !role) {
                results.push('Membre ou rôle introuvable.');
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
              results.push(`Aze rôle **${newRole.name}** créé.`);
            }

            else if (fnName === 'nettoyer_messages') {
              const count = Math.min(Math.max(args.nombre || 5, 1), 100);
              const deleted = await message.channel.bulkDelete(count, true);
              results.push(`Carré, **${deleted.size}** messages supprimés.`);
            }

            else if (fnName === 'moderer_membre') {
              const targetMember = await trouverMembre(message.guild, args.membre);
              const raison = args.raison || 'Action de modération';
              if (!targetMember) {
                results.push('Membre introuvable.');
              } else if (args.action === 'mute') {
                const mins = args.duree_minutes || 10;
                await targetMember.timeout(mins * 60 * 1000, raison);
                results.push(`Aze **${targetMember.user.username}** mute **${mins} min**.`);
              } else if (args.action === 'unmute') {
                await targetMember.timeout(null, raison);
                results.push(`Carré, **${targetMember.user.username}** peut reparler.`);
              } else if (args.action === 'kick') {
                await targetMember.kick(raison);
                results.push(`Aze **${targetMember.user.username}** kick.`);
              } else if (args.action === 'ban') {
                await targetMember.ban({ reason: raison });
                results.push(`Carré, **${targetMember.user.username}** ban.`);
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
                results.push('Y a rien eu ici.');
              } else {
                const summaryComp = await groq.chat.completions.create({
                  model: usedModel,
                  messages: [
                    { role: 'system', content: 'Tu es Ultimate Gohan. Résume en 3 puces ultra-courtes ce qui s\'est dit, sans poser de question à la fin.' },
                    { role: 'user', content: history }
                  ],
                  max_tokens: 200,
                });
                return message.reply(summaryComp.choices[0].message.content);
              }
            }
          } catch (actionErr) {
            console.error(`Erreur action ${fnName}:`, actionErr);
            results.push(`Impossible d'exécuter **${fnName}**.`);
          }
        }

        return message.reply(results.join('\n'));
      }

      await message.reply(responseMessage.content || 'Aze carré.');
    } catch (error) {
      console.error('Erreur API Groq :', error);
      await message.reply(`Petit bug technique : ${error.message || 'Groq répond pas.'}`);
    }
  }
});

// -------------------------------------------------------------
// 6. GESTION DES RÉACTIONS (ROLES)
// -------------------------------------------------------------
client.on(Events.MessageReactionAdd, async (reaction, user) => {
  if (user.bot) return;
  if (reaction.partial) {
    try { await reaction.fetch(); } catch { return; }
  }
  if (reaction.message.id !== ROLES_MESSAGE_ID) return;
  const roleName = REACTION_ROLES[reaction.emoji.name];
  if (!roleName || !reaction.message.guild) return;
  const member = await reaction.message.guild.members.fetch(user.id).catch(() => null);
  const role = reaction.message.guild.roles.cache.find(r => r.name === roleName);
  if (role && member) await member.roles.add(role).catch(() => {});
});

client.on(Events.MessageReactionRemove, async (reaction, user) => {
  if (user.bot) return;
  if (reaction.partial) {
    try { await reaction.fetch(); } catch { return; }
  }
  if (reaction.message.id !== ROLES_MESSAGE_ID) return;
  const roleName = REACTION_ROLES[reaction.emoji.name];
  if (!roleName || !reaction.message.guild) return;
  const member = await reaction.message.guild.members.fetch(user.id).catch(() => null);
  const role = reaction.message.guild.roles.cache.find(r => r.name === roleName);
  if (role && member) await member.roles.remove(role).catch(() => {});
});

// -------------------------------------------------------------
// 7. GESTION DES COMMANDES SLASH
// -------------------------------------------------------------
client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  const { commandName, options, user, guild, channel } = interaction;
  const logChannel = guild.channels.cache.get(LOGS_CHANNEL_ID);

  if (commandName === 'say') {
    if (user.id !== OWNER_ID) {
      return interaction.reply({ content: '❌ Seul bilalzer peut utiliser cette commande !', flags: MessageFlags.Ephemeral });
    }
    const textToSay = options.getString('message');
    await interaction.reply({ content: 'Message envoyé !', flags: MessageFlags.Ephemeral });
    const sentMessage = await channel.send(textToSay);
    if (textToSay.toLowerCase().includes('role') || textToSay.toLowerCase().includes('rôle')) {
      for (const emoji of Object.keys(REACTION_ROLES)) {
        await sentMessage.react(emoji).catch(() => {});
      }
      console.log(`Copie cet ID pour ROLES_MESSAGE_ID : ${sentMessage.id}`);
    }
  }

  if (commandName === 'clear') {
    const amount = options.getInteger('nombre');
    if (amount < 1 || amount > 100) {
      return interaction.reply({ content: 'Nombre entre 1 et 100 requis.', flags: MessageFlags.Ephemeral });
    }
    try {
      const deleted = await channel.bulkDelete(amount, true);
      await interaction.reply({ content: `🧹 **${deleted.size}** messages supprimés.`, flags: MessageFlags.Ephemeral });
      if (logChannel) await logChannel.send(`🧹 **[LOG CLEAR]** ${user.tag} a supprimé **${deleted.size}** messages.`);
    } catch {
      await interaction.reply({ content: 'Impossible de supprimer des messages de plus de 14 jours.', flags: MessageFlags.Ephemeral });
    }
  }

  if (commandName === 'mute') {
    const member = options.getMember('membre');
    const minutes = options.getInteger('duree');
    const reason = options.getString('raison') || 'Aucune raison fournie';
    if (!member || !member.moderatable) {
      return interaction.reply({ content: '❌ Impossible de mute ce membre.', flags: MessageFlags.Ephemeral });
    }
    try {
      await member.timeout(minutes * 60 * 1000, reason);
      await interaction.reply({ content: `🤐 **${member.user.tag}** mute pendant **${minutes} min**. Raison : ${reason}` });
    } catch {
      await interaction.reply({ content: '❌ Erreur lors du mute.', flags: MessageFlags.Ephemeral });
    }
  }

  if (commandName === 'kick') {
    const member = options.getMember('membre');
    const reason = options.getString('raison') || 'Aucune raison fournie';
    if (!member || !member.kickable) {
      return interaction.reply({ content: '❌ Impossible d\'expulser ce membre.', flags: MessageFlags.Ephemeral });
    }
    await member.kick(reason);
    await interaction.reply({ content: `🚪 **${member.user.tag}** expulsé. Raison : ${reason}` });
  }

  if (commandName === 'ban') {
    const member = options.getMember('membre');
    const reason = options.getString('raison') || 'Aucune raison fournie';
    if (!member || !member.bannable) {
      return interaction.reply({ content: '❌ Impossible de bannir ce membre.', flags: MessageFlags.Ephemeral });
    }
    await member.ban({ reason });
    await interaction.reply({ content: `🔨 **${member.user.tag}** banni. Raison : ${reason}` });
  }
});

// -------------------------------------------------------------
// 8. SERVEUR WEB (Render 24/7 + TOS & Privacy) & LOGIN
// -------------------------------------------------------------
const app = express();
const port = process.env.PORT || 3000;

app.get('/', (req, res) => res.send('Bot Ultimate Gohan actif 24/7 !'));
app.get('/tos', (req, res) => res.send('<h1>Conditions d\'Utilisation - Bot Ultimate Gohan</h1><p>Utilisation conforme aux règles Discord.</p>'));
app.get('/privacy', (req, res) => res.send('<h1>Politique de Confidentialité - Bot Ultimate Gohan</h1><p>Aucune donnée vocale ou écrite n\'est conservée.</p>'));

app.listen(port, () => console.log(`Serveur web actif sur le port ${port}`));

if (!TOKEN) {
  console.error('❌ ERREUR CRITIQUE : La variable TOKEN est vide sur Render !');
  process.exit(1);
} else {
  console.log(`🔑 Tentative de connexion avec un token de ${TOKEN.length} caractères...`);
  client.login(TOKEN);
}
