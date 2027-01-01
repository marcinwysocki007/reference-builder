# Deploy auf Render

Schritt-für-Schritt zum Live-Tool. Du brauchst ~30 Minuten + zwei Accounts:

- **GitHub-Account** (für den Code)
- **Render-Account** ([render.com](https://render.com), kostenlos anlegen)

## 1. GitHub-Repo anlegen

1. Geh auf [github.com/new](https://github.com/new)
2. **Repository name**: z.B. `pk-referenzen`
3. **Private** auswählen (wichtig — Code enthält Branding)
4. Nicht README/license/.gitignore initialisieren (haben wir schon)
5. „Create repository"
6. Auf der nächsten Seite siehst du die SSH-/HTTPS-URL, kopiere die

Dann im Terminal vom Projektordner:

```bash
git remote add origin <DEINE-REPO-URL>
git branch -M main
git push -u origin main
```

## 2. Render Blueprint Deploy

1. Auf [dashboard.render.com](https://dashboard.render.com) einloggen
2. **„New" → „Blueprint"** klicken
3. **„Connect GitHub"** falls noch nicht verbunden — Render-App in GitHub installieren und Zugriff auf das Repo geben
4. Repo `pk-referenzen` auswählen → **„Connect"**
5. Render liest `render.yaml` und schlägt eine Ressource vor:
   - **Web Service** `pk-referenzen` (Starter Plan, $7/Monat)
6. **„Apply"** klicken
7. Der Web Service wird erstellt. **Er braucht noch API-Key und Passwort:**
   - Auf den Service klicken → **„Environment"** in der Sidebar
   - Bei `ANTHROPIC_API_KEY`: **„Add value"** → deinen neuen Anthropic-Key einfügen
     - (Falls du noch keinen hast: [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys))
   - Bei `TOOL_PASSWORD`: ein Passwort mit mindestens 12 Zeichen eintragen. Ohne Passwort bleibt das Tool gesperrt
   - **„Save Changes"** — der Deploy startet jetzt automatisch
8. Warten (~5-7 Min für den ersten Build). Logs siehst du live.
9. Wenn Status = **„Live"**, klicke oben auf die URL (z.B. `pk-referenzen.onrender.com`)

## 3. Erster Smoke Test

- Öffne die URL, gib das Passwort ein (Benutzername beliebig) → du siehst die leere Caregivers-Liste (sauberer Start, keine alten Daten)
- „+ Neue Pflegekraft" → Profil-PDF hochladen oder Name eintippen
- Foto + Dokumente hochladen
- Sektion-PDF erstellen → sollte runtergeladen werden

## 4. Beim Tester verteilen

- Schick den Testern die URL und getrennt davon das Passwort
- Passwort ändern: bei Render unter „Environment“ den Wert `TOOL_PASSWORD` ändern

## Wichtige Kosten

- Render Web Service Starter: **$7/Monat** (inkl. 24/7 uptime, kein Spin-Down)
- Render Persistent Disk (1 GB): **$0.25/Monat**
- Anthropic API: **~$0.05-0.15 pro Dokument** je nach Größe (Opus für Vision-PII ist der teure Posten)

Die Datenbank liegt auf der Disk und kostet nichts extra.

## Updates

Jeder `git push` auf `main` löst automatisch einen neuen Deploy aus. Schema-Änderungen (Prisma) werden beim Start per `prisma db push` angewandt — bei additiven Changes ohne Datenverlust, bei destruktiven verweigert Prisma den Deploy und du musst manuell migrieren.

## Troubleshooting

**Build schlägt fehl mit `sharp`-Fehler**: Render-Linux braucht die Linux-Binaries. Sind als optionalDependencies in `package.json` — falls trotzdem Probleme: in der Render-Service-Shell `npm rebuild sharp` laufen lassen.

**Start schlägt fehl mit `prisma db push`**: prüfen, ob die Disk unter `/var/data` eingehängt ist und `STORAGE_DIR` dorthin zeigt.

**Funktion läuft in Timeout**: Render Web Services haben kein Timeout-Limit. Falls trotzdem 502 nach 90s: prüfen ob die Anthropic-API antwortet oder den Key kontingent gerast hat.

**Foto-Uploads landen nicht im persistenten Storage**: prüfen ob `STORAGE_DIR=/var/data/storage` gesetzt ist und das Disk-Mount in der Service-Übersicht erscheint.
