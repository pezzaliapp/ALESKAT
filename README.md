<div align="center">

<img src="icon.svg" width="112" alt="ALESKAT">

# ALESKAT — Deep Sea Survival

**Guida un lombrico bioluminescente negli abissi. Nutriti, cresci, sfuggi ai predatori.**

[![Gioca ora](https://img.shields.io/badge/▶_GIOCA_ORA-00f5ff?style=for-the-badge&labelColor=020b18)](https://pezzaliapp.github.io/ALESKAT/)
<br>
![PWA](https://img.shields.io/badge/PWA-installabile-00c8d4?style=flat-square)
![Offline](https://img.shields.io/badge/offline-100%25-39ff14?style=flat-square)
![Dipendenze](https://img.shields.io/badge/dipendenze-0-9b5de5?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-ffb700?style=flat-square)

<img src="screenshots/mobile-menu.webp" width="230" alt="Menu">&nbsp;
<img src="screenshots/mobile-gioco.webp" width="230" alt="In gioco">&nbsp;
<img src="screenshots/mobile-abissi.webp" width="230" alt="Gli abissi">

</div>

---

## 🌊 Il gioco

Parti dalla superficie e scendi sempre più giù, attraverso le **cinque zone dell'oceano**: dalla luce dell'epipelagica fino al buio totale delle fosse. Più scendi, più l'acqua si fa scura e l'unica luce è quella del tuo corpo — e quella, ingannevole, delle creature che vogliono divorarti.

- **Mangia** krill, meduse, uova, alghe, stelle marine e plancton per ricaricare l'energia e allungarti
- **Concatena le combo** mangiando in fretta: il moltiplicatore arriva fino a ×4
- **Preda o predatore?** Un anello verde indica una creatura che puoi divorare, uno rosso una da cui scappare
- **Raccogli i potenziamenti**: 🫧 Bolla (invulnerabilità) · 🧲 Calamita (attira il cibo) · ⚡ Frenesia (divori tutto, punti ×2)
- **Sopravvivi allo squalo** dal livello 2: le frecce ai bordi ti dicono da dove arriva
- **Lumi**, il pesce guida dorato, a volte ti viene incontro con energia extra

### Creature

| Creatura | Da | Comportamento |
|---|---|---|
| Barracuda | 0 m | Pattuglia, veloce |
| Pesce palla | 60 m | Si gonfia se ti avvicini — e allora è intoccabile |
| Murena | 250 m | Aggressiva, ti insegue |
| Rana pescatrice | 500 m | Ti attira con la sua lanterna luminosa |
| Manta | 800 m | Enorme e pacifica, ma grande da battere |
| Lombrichi rivali | Liv. 2 | Ti cacciano se sono più grandi, fuggono se sono più piccoli |
| Squalo | Liv. 2 | Ti insegue finché non si stanca |

## 🎮 Comandi

| | Movimento | Scatto | Pausa | Audio |
|---|---|---|---|---|
| **Touch** | trascina ovunque (joystick mobile) | spingi a fondo o usa un secondo dito | ⏸ | 🔊 |
| **Mouse** | il lombrico segue il puntatore | tieni premuto | ⏸ | 🔊 |
| **Tastiera** | WASD / frecce | Spazio / Shift | P / Esc | M |
| **Gamepad** | stick sinistro | A / RT | Start | — |

## ✨ Caratteristiche tecniche

- **Zero dipendenze, zero costi** — HTML, CSS e JavaScript puri, ospitato gratis su GitHub Pages
- **Logica a timestep fisso** — stessa velocità su schermi a 60, 90, 120 o 144 Hz
- **Illuminazione dinamica** — buio progressivo con la profondità e luci bioluminescenti in blend additivo
- **Audio procedurale** — musica d'ambiente ed effetti generati in tempo reale con la Web Audio API, nessun file audio
- **Qualità adattiva** — se il dispositivo arranca, la risoluzione si riduce automaticamente
- **PWA completa** — installabile su iPhone, Android e desktop, funziona offline, aggiornamenti senza interrompere la partita
- **Font self-hosted** — nessuna richiesta a server di terze parti (privacy GDPR-friendly)
- **Accessibile** — rispetta "riduci movimento", navigabile da tastiera, vibrazione disattivabile

## 📱 Installazione

Apri **[pezzaliapp.github.io/ALESKAT](https://pezzaliapp.github.io/ALESKAT/)** e:
- **iPhone/iPad** (Safari): Condividi → *Aggiungi alla schermata Home*
- **Android** (Chrome): menu ⋮ → *Installa app*
- **Desktop** (Chrome/Edge): icona di installazione nella barra degli indirizzi

## 🛠 Sviluppo locale

```bash
git clone https://github.com/pezzaliapp/ALESKAT.git
cd ALESKAT
python3 -m http.server 8080
# apri http://localhost:8080
```

### Struttura

```
ALESKAT/
├── index.html              # Interfaccia (menu, HUD, pausa, game over)
├── app.js                  # Motore di gioco (Canvas 2D + Web Audio)
├── style.css               # Stili UI
├── sw.js                   # Service Worker (offline)
├── manifest.json           # Manifest PWA
├── icon.svg / icon-*.png   # Icone
├── og-image.jpg            # Anteprima per i social
├── fonts/                  # Orbitron + Rajdhani (SIL OFL)
├── screenshots/            # Immagini per README e installazione
└── .github/workflows/
    └── deploy.yml          # Pubblicazione automatica su GitHub Pages
```

### Pubblicazione

Ad ogni push su `main` il workflow pubblica il sito su GitHub Pages.
Una sola volta: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

Dopo aver modificato i file, aggiorna `VERSION` in `sw.js` per rinnovare la cache offline.

## 📄 Licenza

Codice: [MIT](LICENSE) — © PezzaliApp
Font: Orbitron e Rajdhani, [SIL Open Font License](fonts/)
