# Tidrapport

Ett Obsidian-plugin för att rapportera tid per projekt och aktivitet. Varje dag sparas som en
vanlig anteckning med en tabell, så rapporterna går att läsa, söka i och rätta för hand.

## Installera

Tidrapport finns inte i Obsidians pluginkatalog. Installera det med BRAT eller för hand.

### Med BRAT (rekommenderas)

[BRAT](https://github.com/TfTHacker/obsidian42-brat) är ett plugin i Obsidians katalog som
installerar plugins direkt från GitHub och håller dem uppdaterade.

1. **Installera BRAT.** Inställningar → Community plugins. Stäng av begränsat läge om det är
   på. Klicka **Browse**, sök efter **BRAT**, klicka **Install** och sedan **Enable**.
2. **Lägg till Tidrapport.** Tryck `Ctrl+P`, skriv "BRAT" och välj kommandot för att lägga till
   ett betaplugin (*Add a beta plugin for testing*). Det går också att göra under
   Inställningar → BRAT → **Add beta plugin**.
3. **Ange repot.** Skriv `RobertLBM/obsidian-tidrapport`, låt versionen vara den senaste, kryssa
   i att pluginet ska slås på direkt och klicka **Add plugin**.

Nya versioner kommer automatiskt när Obsidian startar, om automatisk uppdatering är påslagen i
BRAT:s inställningar. Du kan också köra BRAT-kommandot *Check for updates* via `Ctrl+P`.
Kommandonas namn kan skilja sig lite mellan BRAT-versioner.

### För hand

1. Ladda ner zip-filen, eller `main.js`, `manifest.json` och `styles.css`, från den senaste
   [releasen](https://github.com/RobertLBM/obsidian-tidrapport/releases/latest).
2. Lägg filerna i `<ditt valv>/.obsidian/plugins/tidrapport/`. Mappen `.obsidian` är dold.
3. Starta om Obsidian och slå på **Tidrapport** under Inställningar → Community plugins.

För att uppdatera ersätter du de tre filerna. Rör inte `data.json` i samma mapp. Där ligger dina
inställningar.

## Bygga själv

```sh
npm install
npm test          # enhetstester
npm run build     # bygger main.js
npm run deploy    # bygger och kopierar till valvet
```

`deploy` kopierar `main.js`, `manifest.json` och `styles.css` till mappen i
`TIDRAPPORT_PLUGIN_DIR`, till exempel `<valv>/.obsidian/plugins/tidrapport`. Utan `deploy`:
skapa mappen och kopiera de tre filerna dit för hand.

Första gången: Obsidian → Inställningar → Community plugins → stäng av begränsat läge →
aktivera **Tidrapport**. Efter en ny `deploy`: stäng av och slå på pluginet igen, eller starta om
Obsidian.

## Använda

- **Tidrapport: Öppna tidrapport** (eller klockikonen) öppnar sidopanelen.
- **Tidrapport: Lägg till tidpost** öppnar formuläret för idag var du än är. Kan knytas till ett
  kortkommando under Inställningar → Kortkommandon.
- Projekt och aktiviteter hanteras under Inställningar → Tidrapport. De visas i alfabetisk ordning.

## Återkommande poster

Under Inställningar → Tidrapport → **Återkommande poster** lägger du in möten som återkommer, med
veckodagar, intervall, startdatum, projekt, aktivitet och valfri tid och kommentar. Du kan också
kryssa i **Gör återkommande** när du lägger till en ny post. De läggs in automatiskt när du
rapporterar första gången en sådan dag, det vill säga när dagsfilen skapas (även när du flyttar en
post till en dag utan fil), och märks med **återkommande** i panelen.

- Intervall är antal veckor: 1 = varje vecka, 2 = varannan vecka. Veckorna räknas från startdatumets
  vecka, och inget läggs in före startdatumet. Från formuläret blir startdatum postens datum.
- Gör du en post återkommande och det redan finns en likadan varje vecka (samma projekt, aktivitet
  och kommentar) läggs veckodagarna till på den.
- Är mötet inställt tar du bort posten. Den kommer inte tillbaka, eftersom dagsfilen redan finns.
- Är posten du lägger till samma möte (samma projekt och aktivitet, och samma kommentar om den
  återkommande posten har en) läggs mötet inte in två gånger.
- Saknar den återkommande posten tid eller kommentar måste du fylla i dem före export.

## Exportera till Swinx

Knappen **Exportera vecka N till Swinx** i panelen (eller kommandot **Tidrapport: Exportera
veckan till Swinx**) öppnar en ruta för veckan som panelen visar. Där ser du per dag vad som är
nytt och vad som redan har exporterats, och väljer:

- **Från och med** – dagar före startdagen hoppas över (skriptet listar dem under "Hoppar över").
- **Bara det som inte har exporterats** (ikryssad från början) – bara nya poster och ökad tid går
  med. Har onsdag 6 h exporterade och du lägger till 2 h exporteras bara de 2 h. Kryssa ur den om
  förra exporten aldrig kom in i Swinx; då exporteras allt från startdagen.

Skriptet `swinx-fill.ps1`, som fyller i veckan i Swinx, ingår inte i det här repot.

Exporten skriver `ÅÅÅÅ-vVV-weeks.json` i mappen där `swinx-fill.ps1` ligger (standard
`C:\Git\tools\swinx-fill`, ändras under Inställningar → Tidrapport) och visar kommandot som kör
skriptet, med en knapp för att kopiera det.

- Pluginet minns vad som har exporterats när filen sparas, inte när du kör skriptet. Minnet
  ligger i `data.json`, för de tio senast exporterade veckorna.
- Rutan varnar (men stoppar inte) när tid har minskat eller tagits bort efter exporten – det
  rättar du för hand i Swinx, och efter nästa export från den dagen räknas det som rättat – när
  redan exporterade timmar kommer in två gånger, och när det finns nya timmar före startdagen.
- Varje unik kombination av Projekt, Aktivitet och Kommentar blir en rad i Swinx. Samma
  kommentar flera dagar hamnar på samma rad; samma kommentar två gånger samma dag summeras.
- Exporten stoppar och listar vad som måste rättas om en post från startdagen saknar tid eller
  kommentar, en rad inte kunde läsas, en kod saknas i registret, en cell får mer än 24 h eller
  det inte finns något att exportera. Klicka på ett fel för att gå till dagen.
- Fungerar bara i Obsidian på datorn.

## Filformat

En fil per dag, i en mapp per år och vecka: `Tidsrapportering/ÅÅÅÅ/vVV/ÅÅÅÅ-MM-DD.md`, till
exempel `Tidsrapportering/2026/v48/2026-11-25.md`.

- Året är veckans år, samma som veckonumret. Dagar runt nyår kan därför ligga under året innan,
  till exempel `2026/v53/2027-01-01.md`.
- När Obsidian startar flyttar pluginet dagsfiler som ligger fel i rapportmappen (till exempel
  direkt i den) till rätt mapp. Länkar till filerna följer med. Finns det redan en fil för samma
  datum i veckomappen flyttas ingenting, och ett meddelande säger vilka filer det gäller.

Så här ser en dagsfil ut:

```markdown
| Projekt  | Aktivitet  | Tid | Kommentar       |
| -------- | ---------- | --- | --------------- |
| 1547-100 | PROJEKTL_D | 2   | Ärendehantering |
| 1321     | UTVBUG_I   |     |                 |
```

- Tabellen känns igen på rubrikraden `Projekt | Aktivitet | Tid | Kommentar`.
- Tid i timmar med kommatecken: `2`, `0,5`, `1,5`. Tom tid betyder att den fylls i senare.
- Text före och efter tabellen lämnas orörd. Rader som inte går att tolka ligger kvar och visas
  som varningar i panelen.

## Licens

MIT, se [LICENSE](LICENSE).
