# Level Lock

Steuern Sie Ihre [Level](https://level.co)-Smart-Locks aus Gladys: Zustand verriegelt / entriegelt, Tür offen oder zu, schwache Batterie, Ver- und Entriegeln aus der Ferne, Szenen und Dashboard.

Die Integration läuft über die Level-Cloud, wie die Level-Home-App. Ihre API ist inoffiziell (von der Home-Assistant-Community dokumentiert) und kann sich ohne Vorankündigung ändern.

## Voraussetzungen

- Ein Level-Schloss (Level Bolt, Level Lock, Level Lock+…), eingerichtet mit der App **Level Home**.
- Ein Level-Konto, das **Eigentümer oder Admin** des Schlosses ist.
- Ein **Level Connect** (WLAN-Bridge), um aus Gladys zu ver- und entriegeln. Ohne Bridge zeigt Gladys nur den in der Cloud bekannten Zustand.

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store der externen Integrationen.
2. Suchen Sie **Level Lock** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container startet: Die Integration erscheint in der Liste.

## Konfiguration

1. Öffnen Sie den Reiter **Konfiguration** der Integration.
2. Geben Sie die **E-Mail** (oder die Telefonnummer im internationalen Format) und das **Passwort** Ihres Level-Kontos ein und speichern Sie.
3. Die Integration verbindet sich und zeigt „Verbunden“. Die Schaltfläche **Verbindung testen** listet die gefundenen Schlösser.

Das Passwort bleibt in Gladys: Es entschlüsselt auch den Schlüssel, der die Befehle an das Schloss signiert. Es wird nie im Klartext an Level gesendet und nie protokolliert. Das Sitzungstoken liegt im Volume `/data` der Integration, damit ein Neustart keine neue Anmeldung braucht.

### Zwei-Faktor-Authentifizierung

Verlangt Ihr Level-Konto einen Code, zeigt es der Verbindungsstatus an:

1. Klicken Sie auf **Code senden** und wählen Sie E-Mail oder SMS.
2. Geben Sie den erhaltenen Code unter **Code bestätigen** ein.

Das Aktualisierungsintervall (standardmäßig 60 Sekunden, mindestens 30) legt fest, wie oft der Zustand aus der Level-Cloud gelesen wird.

## Geräte

Öffnen Sie den Reiter **Erkennung** und fügen Sie Ihre Schlösser hinzu. Jedes Schloss bringt:

| Funktion         | Wert                                                                       |
| ---------------- | -------------------------------------------------------------------------- |
| Schloss          | 1 verriegelt, 0 entriegelt. Nur mit einem Level Connect steuerbar.         |
| Tür              | Offen oder zu, für Schlösser mit Türsensor (Door Sense).                   |
| Batterie schwach | 1, wenn das Schloss eine schwache Batterie meldet (Level liefert keine %). |

Das **Cloud**-Abzeichen jedes Schlosses wechselt zu **nicht erreichbar**, wenn sein Level Connect nicht mehr antwortet; ein orangefarbener Punkt markiert ein Schloss ohne Level Connect.

Ein Befehl kann bis zu einer Minute dauern: Die Cloud leitet ihn an die Bridge weiter, die per Bluetooth mit dem Schloss spricht. Ein Befehl mit unbekanntem Ergebnis wird nie automatisch wiederholt: Prüfen Sie die Tür, bevor Sie es erneut versuchen.

## Szenen und Dashboards

### Auslöser

- **Schloss ver- oder entriegelt**: Ein Schloss wurde außerhalb von Gladys betätigt. Filter nach Schloss, Vorgang und Weg (Tastenfeld, von Hand, automatische Verriegelung, Berührung, Level-App, aus der Ferne, NFC, Smart Home). Variablen: `operation`, `source`, `lock_name`. Von Gladys gesendete Befehle lösen ihn nicht aus, damit eine Szene nie in eine Schleife gerät.
- **Schloss blockiert**: Der Riegel blieb auf halbem Weg stehen, die Tür ist nicht gesichert.
- **Schlossbatterie schwach**: bald ersetzen.
- **Level Connect offline**: Die WLAN-Bridge antwortet nicht mehr.

### Aktionen

- **Level-Schloss ver- oder entriegeln**: liefert `success`, `locked` (danach verriegelt) und `result` (Antwort des Schlosses: `success`, `door_open`, `stall`, `unknown`…).
- **Prüfen, ob alles verriegelt ist**: liest sofort die Cloud und liefert `all_locked`, `not_locked_count` und `not_locked_names`. Ideal vor dem Schlafengehen oder vor dem Scharfschalten der Alarmanlage.

### Widget

Das Widget **Level-Schlösser** zeigt alle Schlösser auf einen Blick: wie viele verriegelt sind, offene Türen, schwache Batterien, eine Zeile pro Schloss, die letzte Aktivität, eine Schaltfläche **Alle verriegeln** (mit Rückfrage) und **Aktualisieren**.

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Forum der Gladys-Community](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/prohand/gladys-level-lock/issues).
