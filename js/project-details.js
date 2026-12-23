/**
 * Case studies, in the order "Next" walks through them. Ids are public: resumes and
 * messages link to #detail/<id>, so never rename one.
 *
 * lead: the project in a sentence or two. about: where it was built, and with what.
 * highlights: [value, label]. links: [label, url]. sections: items (a list) or body.
 * media: the first item opens in the viewer. A video may set a poster.
 */
window.PORTFOLIO_PROJECTS = [
  {
    id: 'ourora-connect',
    title: 'Ourora Connect',
    lead: 'One private app made for just the two of you. No public profile, no groups, no forwards.',
    about: 'Founding Engineer at Ourora Expressions since 2026, one of two engineers on the app. Flutter, Riverpod, WebSockets, WebRTC, Node.js and Firebase.',
    highlights: [['5K+', 'downloads on Google Play'], ['19', 'releases since March 2026'], ['187', 'of my pull requests merged']],
    links: [
      ['Google Play', 'https://play.google.com/store/apps/details?id=com.ourora.connect'],
      ['App Store', 'https://apps.apple.com/us/app/ourora-connect/id6759134873'],
      ['Launch post', 'https://x.com/0p3nsky_/status/2055249561841795282'],
      ['ourora.in', 'https://ourora.in']
    ],
    media: [
      { url: 'images/ourora/demo.mp4', poster: 'images/ourora/demo-poster.webp', caption: 'Product walkthrough on iPhone and Android' },
      { url: 'images/ourora/launch-film.mp4', poster: 'images/ourora/launch-film-poster.webp', caption: 'Launch film' }
    ],
    sections: [
      { title: 'Why it matters', body: 'Your phone is full of people, and the photos and messages that matter most get lost between them. Ourora gives a couple one space of their own.' },
      { title: 'What I built', items: ['Client-side encryption for messages and media.', 'Live chat state over WebSockets.', 'Push notifications and background sync.'] },
      { title: 'What we shipped together', items: ['End-to-end encrypted chat, with a sixteen-word phrase to recover your keys.', 'Memories, a shared encrypted photo vault with albums.', 'Voice and video calls, nudges and home-screen widgets.'] }
    ]
  },
  {
    id: 'mobilespec',
    title: 'MobileSpec',
    lead: 'Faster on-device AI on Arm phones, by giving each phase of llama.cpp the threads it can use.',
    about: 'Built for the Arm AI Optimization Challenge 2026. C++, Android NDK, llama.cpp, Vulkan and Kotlin.',
    highlights: [['2.07\u00d7', 'faster sustained decode'], ['9.4\u00d7', 'steadier decode speed'], ['965 ms', 'slowest first token, was 2,319 ms']],
    links: [['GitHub', 'https://github.com/ManishModak/llama-edge-android'], ['Raw benchmark data', 'https://github.com/ManishModak/llama-edge-android/tree/main/benchmarks/results/20260807-real-generation'], ['Video', 'https://youtu.be/1F8mwah88rA']],
    media: [{ url: 'images/mobilespec/phase-policy.webp', caption: 'Stock defaults against the phase-aware policy, 15 sustained runs each' }],
    sections: [
      { title: 'The insight', body: 'Reading the prompt is limited by compute, so it gets all 8 threads. Writing the answer is limited by memory: two big cores already saturate it, and eight make the small cores spin, heating the phone until it throttles. So it reads with 8 threads and writes with 2.' },
      { title: 'The result', body: 'From 5.39 to 11.18 tokens per second with Llama 3.2 1B (Q4_0) on a Redmi Note 14 5G, 15 runs each, using no more memory.' }
    ]
  },
  {
    id: 'parallax-connect',
    title: 'Parallax Connect',
    lead: 'Leave the model running at home and use it from your phone, without a third-party cloud seeing your data.',
    about: 'Won Gradient\u2019s Build Your Own AI Lab hackathon, 2025. Flutter, FastAPI, on-device OCR and local LLMs.',
    links: [['GitHub', 'https://github.com/ManishModak/parallax-connect-mobile'], ['Video', 'https://youtu.be/1G5gAEA_tz8']],
    media: [
      { url: 'images/parallax-connect/Qr_plus_normal_chat.mp4', poster: 'images/parallax-connect/Qr_plus_normal_chat-poster.webp', caption: 'Scan a QR code to pair, then chat' },
      { url: 'images/parallax-connect/private_chat.mp4', poster: 'images/parallax-connect/private_chat-poster.webp', caption: 'Streaming chat from a local model' },
      { url: 'images/parallax-connect/settings.mp4', poster: 'images/parallax-connect/settings-poster.webp', caption: 'Middleware settings and modes' },
      { url: 'images/parallax-connect/export.mp4', poster: 'images/parallax-connect/export-poster.webp', caption: 'Exporting history' },
      { url: 'images/parallax-connect/architecture.webp', caption: 'System architecture' }
    ],
    sections: [
      { title: 'Why I built this', body: 'Running open models on your own GPU is powerful, but it pins you to your desk.' },
      { title: 'How it works', items: [
        'The Flutter app pairs by QR code, streams chat and reads text from photos on the phone.',
        'A FastAPI layer handles web search, PDFs and heavier OCR.',
        'Parallax or Ollama runs the model on your machine, behind a password-protected tunnel.'
      ] }
    ]
  },
  {
    id: 'black-box',
    title: 'Black Box',
    lead: 'Before this accident, did the aircraft or its fleet report trouble at that spot?',
    about: 'Our Graph Hacks 2026 entry, built with Divyam. FalkorDB, MCP, TypeScript, Next.js and three.js.',
    highlights: [['225k', 'FAA maintenance reports'], ['4,235', 'NTSB investigations'], ['26', 'MCP tools for the agent']],
    links: [['GitHub', 'https://github.com/divyam2356/GraphsHackathon'], ['Video', 'https://youtu.be/knjB0BusVGM']],
    media: [
      { url: 'images/blackbox/unroll.mp4', poster: 'images/blackbox/unroll-poster.webp', caption: 'Skin-crack reports on a 3D 737, unrolled into the fleet map' },
      { url: 'images/blackbox/replay.mp4', poster: 'images/blackbox/replay-poster.webp', caption: 'Fleet replay: each frame is the 12 months before the date, up to the accident' },
      { url: 'images/blackbox/board.webp', caption: 'The Board: crack map, an agent run with every MCP call, and the evidence graph' },
      { url: 'images/blackbox/story-backtest.webp', caption: 'Backtest against 1,000 shuffles: once the leaks are closed, the lift is gone' },
      { url: 'images/blackbox/story-approval.webp', caption: 'The agent drafts a failure mode, only a person can approve it' }
    ],
    sections: [
      { title: 'The case: Southwest 812', body: 'In April 2011 a Southwest 737 lost a five-foot strip of its roof at 34,000 feet. A year earlier, mechanics on the same aircraft had reported two cracked clips on one line of the fuselage, one of them 24 inches from where the skin later tore.' },
      { title: 'How it works', items: [
        'Reports, accidents, aircraft and locations sit in one graph, joined by tail number and by place on the aircraft.',
        'The agent never writes its own queries. It calls 26 fixed tools, and a time filter hides everything after the investigation date.',
        'It can draft a failure mode with evidence. Only a person can approve one.'
      ] },
      { title: 'Testing it honestly', body: 'A naive backtest looked 2.87\u00d7 better than chance. We closed two leaks and it fell to 0.88\u00d7, no better than chance. So Black Box hands a person leads to check, not predictions.' }
    ]
  },
  {
    id: 'pcbuildsage',
    title: 'PCBuildSage',
    lead: 'Describe your budget and needs. Get builds from parts in stock at Indian retailers, with totals and compatibility checked by code, not the AI.',
    about: 'Open source, in active development. Next.js, TypeScript, Python, Crawl4AI and SQLite.',
    highlights: [['5+', 'Indian retailers'], ['2\u00d7', 'catalog refreshes a day']],
    links: [['Try it', 'https://pcbuildsage.onrender.com/'], ['Today\u2019s builds', 'https://manishmodak.github.io/pcbuildsage/'], ['GitHub', 'https://github.com/ManishModak/pcbuildsage']],
    media: [
      { url: 'images/pcbuildsage/home.webp', caption: 'The live site' },
      { url: 'images/pcbuildsage/builds.mp4', poster: 'images/pcbuildsage/builds.webp', caption: 'Two example builds, with the shops, prices and checks' }
    ],
    sections: [
      { title: 'Why I built this', body: 'A chatbot only sees the pages its search finds, and does the maths itself. Price-comparison sites see real stock, but you can\u2019t tell them \u201cI already own an RTX 4070, build a quiet PC around it\u201d. PCBuildSage does both.' },
      { title: 'How it works', items: [
        'Scrapers pull listings twice a day. A new retailer is one JSON profile, no code.',
        'The model searches that catalog through tools, and runs on the model you choose: Gemini, OpenRouter, NVIDIA, or one on your own machine.',
        'Fixed rules check sockets, memory, wattage and clearance before any build is shown. Anything unverified says so.'
      ] },
      { title: 'Privacy', body: 'No accounts and no tracking cookies. Your API key stays in your browser session and is never stored on the server.' }
    ]
  },
  {
    id: 'necro-pet',
    title: 'Necro-Pet',
    lead: 'A desktop pet that lives on your commits. File saves feed it, neglect kills it, and then it haunts you.',
    about: 'Built for Kiroween 2025. Electron, React, TypeScript and MCP.',
    links: [['GitHub', 'https://github.com/ManishModak/necro-pet'], ['Video', 'https://youtu.be/VSRB3CIGBws']],
    media: [
      { url: 'images/necro-pet/demo-optimized.mp4', poster: 'images/necro-pet/demo-optimized-poster.webp', caption: 'Necro-Pet on the desktop' },
      { url: 'images/necro-pet/egg.mp4', poster: 'images/necro-pet/egg-poster.webp', caption: 'Egg: waiting for your first saves' },
      { url: 'images/necro-pet/larva.mp4', poster: 'images/necro-pet/larva-poster.webp', caption: 'Larva' },
      { url: 'images/necro-pet/beast.mp4', poster: 'images/necro-pet/beast-poster.webp', caption: 'Beast: evolved through high activity' },
      { url: 'images/necro-pet/ghost.mp4', poster: 'images/necro-pet/ghost-poster.webp', caption: 'Ghost: stop saving and it haunts you' }
    ],
    sections: [
      { title: 'How it works', items: [
        'An 8-bit companion floats over your desktop.',
        'A file watcher turns saves and commits into food and XP.',
        'Its world has your real weather, through an Open-Meteo MCP server.'
      ] }
    ]
  },
  {
    id: 'kaggle',
    title: 'Kaggle',
    lead: 'One silver medal and three bronze. The silver was for naming molecules from their mass spectra, on my own.',
    about: 'Competitions Expert since 2026. Python, PyTorch, LightGBM and LoRA fine-tuning.',
    highlights: [['217', 'of 7,275 teams, Enveda CASMI 2026 (silver)'], ['238', 'of 4,185 teams, NVIDIA Nemotron (bronze)'], ['438', 'of 6,125 teams, ROGII (bronze)'], ['812', 'of 10,148 teams, Kaggriculture (bronze)']],
    links: [['All my results', 'https://www.kaggle.com/manishmodak/competitions'], ['The silver competition', 'https://www.kaggle.com/competitions/enveda-CASMI26-molecule-id-mass-spectra']],
    media: [{ url: 'images/kaggle/fields.webp', caption: 'Every dot is a team, winner in the middle. The bright one is mine.' }],
    sections: [
      { title: 'The silver: molecules from mass spectra', items: [
        'You get the spectrum of a molecule nobody has labelled and rank up to 25 structures it could be.',
        'My entry pulls candidates from public chemistry databases, then scores each one with models that read the spectrum and models that predict what its spectrum should look like.',
        'A LightGBM ranker weighs those scores and puts the list in order.'
      ] },
      { title: 'The bronzes', items: [
        'NVIDIA Nemotron: in a team, fine-tuned a 30B model with LoRA to solve reasoning puzzles.',
        'ROGII: with Divyam, predicted rock layers along horizontal wells from drilling logs.',
        'Kaggriculture: an agent that plays a farming game against other agents, trained on replays of the best players.'
      ] }
    ]
  }
];

// Every design sits in its own folder, one below images/.
window.PORTFOLIO_PROJECTS.forEach(({ media = [] }) => media.forEach((item) => {
  item.url = '../' + item.url;
  if (item.poster) item.poster = '../' + item.poster;
}));
