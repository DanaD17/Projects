# Mini AI Interviewer · TypeScript

Aplicație web în engleză pentru interviuri cu patru întrebări. Claude adaptează întrebările, reformulează la cerere și cere detalii când un răspuns e vag. Numai răspunsurile acceptate avansează progresul. La final, raportul și transcriptul sunt disponibile în JSON. Pagina **Analysis** citește rapoartele locale pentru graficele **Themes**, **Sentiment** și **Keywords**, cu filtrare după subiect.

## Pornire locală

Din acest folder, cu Node.js 24.12 sau mai nou și PowerShell 7:

```powershell
$env:ANTHROPIC_API_KEY = Read-Host -MaskInput "Claude API key"
npm start
```

Deschide [localhost:8501](http://localhost:8501). Node rulează fișierele TypeScript direct, fără dependențe npm la rulare. Cheia Claude rămâne pe server. Opțional, setează `PORT` dacă portul 8501 este folosit de versiunea Python.

Pentru completare în editor și verificarea tipurilor, rulează `npm install`, apoi `npm run typecheck` din acest folder. `@types/node` furnizează declarațiile TypeScript pentru module precum `node:fs`.

## Reîncărcare automată a interfeței

Rulează `npm run dev` pentru dezvoltare locală. Pentru Docker, pornește cu:

```powershell
docker compose -f compose.yaml -f compose.dev.yaml up --build
```

Setează cheia Claude în același terminal dacă vrei să testezi interviul. Modificările salvate în `public/` reîncarcă automat pagina. În Docker, folderul este montat direct în container. Pentru modificări la codul de server, repornește procesul local sau reconstruiește imaginea Docker.

## Consum de tokeni

Fiecare interviu nou salvează în JSON câmpul `token_usage`, cu totalurile `input_tokens` și `output_tokens` raportate de Claude. Sunt incluse întrebările, verificările, clarificările, reformulările și raportul final. Totalurile se actualizează pe parcursul interviului. Cererile pentru care API-ul nu returnează date de consum nu pot fi contabilizate. Fișierele mai vechi fără acest câmp rămân compatibile cu pagina **Analysis**.

## Pornire cu Docker Compose

Pornește Docker Desktop în modul Linux containers. În PowerShell 7:

```powershell
$env:ANTHROPIC_API_KEY = Read-Host -MaskInput "Claude API key"
docker compose up --build
```

Deschide [localhost:8502](http://localhost:8502). Dacă ai nevoie de alt port pe calculator, setează `INTERVIEWER_PORT` înainte de a porni Compose. Cheia ajunge în container printr-un fișier secret. Fișierele JSON sunt păstrate local în `interviews/`. Poți copia în acest folder și rapoarte din aplicația Python.

## Fișiere

| Fișier | Rol |
|---|---|
| `server.ts` | Server HTTP, rute API și servirea interfeței. |
| `interview.ts` | Starea sesiunii, progresul și salvarea interviurilor. |
| `llm.ts`, `prompts.ts` | Apelurile către Claude și prompturile. |
| `analysis.ts` | Citirea rapoartelor și numărarea temelor, sentimentelor și cuvintelor-cheie. |
| `public/interview.html`, `public/interview.css`, `public/interview.ts` | Pagina de chat disponibilă la `/`. |
| `public/analysis.html`, `public/analysis.css`, `public/analysis.ts` | Pagina graficelor disponibilă la `/analysis`. |
| `public/shared.css` | Stiluri comune pentru navigare și elementele de bază. |

Poți trece din Interview în Analysis și reveni la interviul din aceeași filă cât timp serverul rulează.
