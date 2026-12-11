# Level Lock

Control your [Level](https://level.co) smart locks from Gladys: locked / unlocked state, door open or closed, low battery, remote locking and unlocking, scenes and dashboard.

The integration goes through the Level cloud, like the Level Home app. Its API is unofficial (documented by the Home Assistant community) and may change without notice.

## Requirements

- A Level lock (Level Bolt, Level Lock, Level Lock+…) set up with the **Level Home** app.
- A Level account that is **owner or admin** of the lock.
- A **Level Connect** (Wi-Fi bridge) to lock and unlock from Gladys. Without a bridge, Gladys only shows the state known to the cloud.

## Install

1. In Gladys, open **Integrations**, then the external integrations store.
2. Search for **Level Lock** and click **Install**.
3. Wait for the container to start: the integration shows up in the list.

## Configuration

1. Open the **Configuration** tab of the integration.
2. Enter the **email** (or the phone number in international format) and the **password** of your Level account, then save.
3. The integration connects and shows "Connected". The **Test the connection** button lists the locks found.

The password stays in Gladys: it also decrypts the key that signs the commands sent to the lock. It is never sent in clear to Level, nor written to the logs. The session token is kept in the integration's `/data` volume, so a restart does not sign in again.

### Two-factor authentication

When your Level account asks for a code, the connection status says so:

1. Click **Send the verification code**, choosing email or text message.
2. Enter the code you received in **Confirm the code**.

The refresh interval (60 seconds by default, 30 at least) sets how often the state is read from the Level cloud.

## Devices

Open the **Discovery** tab and add your locks. Each lock brings:

| Feature     | Value                                                              |
| ----------- | ------------------------------------------------------------------ |
| Lock        | 1 locked, 0 unlocked. Controllable only with a Level Connect.      |
| Door        | Open or closed, for the locks with the door sensor (Door Sense).   |
| Low battery | 1 when the lock reports a low battery (Level gives no percentage). |

The **cloud** badge of each lock turns **unreachable** when its Level Connect stops answering; an orange dot flags a lock without Level Connect.

A command can take up to a minute: the cloud relays it to the bridge, which talks to the lock over Bluetooth. A command whose outcome is unknown is never resent automatically: check the door before trying again.

## Scenes and dashboards

### Triggers

- **Lock locked or unlocked**: a lock was operated outside Gladys. Filter by lock, operation and how (keypad, by hand, auto-lock, touch, Level app, remote, NFC, smart home). Variables: `operation`, `source`, `lock_name`. Commands sent by Gladys do not fire it, so a scene never loops on itself.
- **Lock jammed**: the bolt stopped halfway, the door is not secured.
- **Lock battery low**: replace it soon.
- **Level Connect offline**: the Wi-Fi bridge stopped answering.

### Actions

- **Lock or unlock a Level lock**: returns `success`, `locked` (locked afterwards) and `result` (the lock's answer: `success`, `door_open`, `stall`, `unknown`…).
- **Check that every lock is locked**: reads the cloud right away and returns `all_locked`, `not_locked_count` and `not_locked_names`. Perfect at bedtime or before arming the alarm.

### Widget

The **Level locks** widget shows every lock at a glance: how many are locked, open doors, low batteries, one row per lock, the last activity, a **Lock all** button (asks first) and a **Refresh** button.

## Help

A question or a problem? Ask on the [Gladys community forum](https://community.gladysassistant.com) or open an issue on the [GitHub repository](https://github.com/prohand/gladys-level-lock/issues).
