# Samshush

Root your Samsung TV and disable unwanted voice, advertising and background
services, with optional removal of selected apps and models. Service and app-disable
controls are reversible; package removal has separate recovery limits.

It has been tested on the
Frame Pro QN65LS03FWFXZA running firmware 1301.0 (Aug/Sept 2026 era), but should run on any modern Samsung TV

## How it works

Samshush runs on your computer and connects to your TV over the local network.
It uses Python tools and temporary helpers on the TV:

- **Connect:** Samsung's Smart Development Bridge (SDB) provides the connection
  on TCP port 26101. A command-injection flaw lets Samshush run shell commands.
- **Get root:** Flaws in the TV's .NET runtime and Samsung's archive launcher
  provide temporary root access. No firmware flashing is needed.
- **Apply changes:** Samshush saves the original state, blocks selected apps and
  services, and filters the certificate files. The helper sends results back over
  an authenticated TCP connection, then exits. Restore commands undo service and
  app-disable changes. The `packages remove` command uses the native uninstaller
  after a verified backup to your computer.

App blocks use persistent settings. An optional startup hook reapplies service
masks and certificate changes in the background, without your computer. Remove it
with `startup remove` before restoring those controls. Firmware updates can reset
the changes or patch the root exploit, so check compatibility before updating.

## Usage

1. Connect your TV and computer to the same network. On the TV, open **Apps →
   App Settings**, enter **12345**, enable **Developer Mode**, enter your computer’s
   LAN IP address, and reboot. See [Samsung’s setup guide](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html)
   if your menus differ.
2. Clone the repository, then open it in your coding agent:

   ```sh
   git clone https://github.com/elithrar/samshush.git
   cd samshush
   ```

3. Copy this prompt into your coding agent:

   ```text
   Read AGENTS.md, then find and connect to my Samsung TV on the local network.
   Use this repo’s uv-driven Python tools to verify compatibility and apply its
   supported privacy controls. Follow the README recommendations, preserve normal
   TV functions, verify each change, and explain the results and how to undo them.
   ```

> This was developed using GPT-6 Astra. I expect other frontier models to be
> successful given the prompt and tools in this repo. But your mileage may vary
> if you’re using smaller/quantized or previous-generation models.

Your agent handles dependencies, compatibility checks and recovery using
[AGENTS.md](AGENTS.md). The standard Samsung SDK can check package registrations
and uninstall the returned screen-analysis model. Other Samshush TV controls
and audits require temporary root access.

## Findings & Services

These recommendations assume you use HDMI devices and streaming apps, and don’t
need voice assistants or sound monitoring. “Disabled” and “kept enabled” describe
the tested Frame Pro configuration; manual recommendations are identified separately.
Optional controls still require the owner’s approval on other installations.

| Service or feature | Control or recommendation | What we found and why |
| --- | --- | --- |
| Bixby, Alexa and voice recognition | Selected apps disabled | Native app blocks prevent selected assistants, speech recognition and wake-word apps from launching. Verification also checks for surviving built-in .NET apps that use a shared launcher. |
| Always-on voice and far-field listening | Selected services disabled | Dedicated services support voice activation, including standby paths. Disabling the visible assistant alone does not cover them. |
| Virtual microphones, Bluetooth HFP and soundbar voice passthrough | Selected services disabled | These add microphone inputs beyond the TV’s built-in mic. Blocking them can remove hands-free features. Keep normal Bluetooth and audio output services. |
| SmartThings and SmartThings Find | Selected integrations disabled | Samshush blocks the selected client, plugin, hub and Find apps and the IoT hub startup paths. The shared sensor service stays enabled for light sync. |
| SmartThings Sound Sensor / Pet Care | Sound sensing settings off | SmartThings can trigger events from sound, including in standby. The shared sensor service also handles light sync, so keep it enabled. |
| Ambient sound and ultrasonic Art presence | Disabled | `ambient-sound` uses the microphone for sound and presence detection. Blocking it removes automatic presence detection. Manual Art Mode still works. |
| Wi-Fi motion and presence sensing | Selected services disabled | Blocks the LAN-presence, Wi-Fi motion, user-presence and awareness services. Automatic presence-based dimming, power saving and Art wake may be lost; normal networking remains enabled. |
| Viewing Information Services | Manual opt-out recommended | Viewing-data consent is separate from voice settings. Turn it off in the TV’s privacy settings. |
| Content analysis and iACR | Kept enabled | Content analysis handles logo recognition and HDMI auto-detection. iACR provides playback controls. Disabling these can break useful input features. |
| Screen-based game/app recognition | Disabled | The detector requests 960×540 frames at a configured 2.5-second interval, then feeds a 64×64 image into an INT8 model. Samshush blocks the recognition launcher and UI-image detector. |
| Recognition models and AI interpreter | Selected packages removed | The screen-analysis manager can reinstall the non-branded model before boot-time controls take effect. Keep the runtime blocks and recheck after restart. The standard Samsung SDK can uninstall the returned model. |
| Samsung Analytics app | Removed; service updater blocked | The standalone app and its storage are absent. Its separate service updater is disabled to block that reinstall path; other apps may still collect analytics. |
| Samsung service updater | Disabled | Blocks its Analytics reinstall path and automatic Samsung Account, Knox and other Samsung service updates. Existing services and manual firmware updates remain enabled. |
| Visual analysis and subtitle recognition | Selected services disabled | The screen-analysis and cognition managers sit outside the existing game/app recognition block. Disabling them removes food/text discovery and subtitle recognition; ordinary subtitles and accessibility need separate checks. |
| Advertising and usage analytics | Selected components disabled | Samshush blocks Adagent, targeted-ad, CoBA ads and the selected analytics and diagnostic-reporting services. Other apps may still send telemetry. |
| TV Plus, Gaming Hub and Samsung Health | Selected apps disabled | Samshush blocks the selected apps and Health startup paths. Shared TV Plus broadcast and channel services stay enabled. |
| PISA shared framework | Kept enabled | PISA schedules account-consent and customization services as well as ads. Block its separate adagent app to preserve those other functions. |
| Remote support and shop management | Selected services disabled | Remote Management, Easy Support and Shop Care services are blocked. The separate Maintenance Mode backup/restore services and owner maintenance access are preserved. |
| Remote PC | App and service disabled | The Remote PC launcher and manager are blocked. Its sandbox and shared browser remain intact. This is not a vulnerability finding. |
| Gaming Hub backends | Selected apps and services disabled | Two backend apps and the daemon startup path are blocked separately from Gaming Hub’s frontend. HDMI Game Mode, Game Bar and controller support are outside this group. |
| Alexa startup helper | Not registered on the tested TV | The extracted firmware includes a separate jump-starter app. Its optional control requires that exact app registration; it was not applied on this TV. |
| Context-aware data collection | Selected service package removed; collector disabled | The main context-aware package is uninstalled and its data logger is stopped and masked. Other apps and context agents may still collect data. |
| App and model delivery | Selected automatic delivery paths disabled | Blocks three app sync/update helpers and the background-update service. Shared package tools, appbinary-manager and manual firmware updates remain enabled; this does not prevent privileged firmware from reinstalling an app. |
| HDMI-CEC / Anynet+ and ARC/eARC | Kept enabled | CEC handles device power and remote commands. ARC/eARC sends audio to the soundbar. |
| eMudhra / emSign trust roots | Four selected roots removed | Samshush filters these roots from 11 certificate files and leaves other certificates intact. Embedded app trust stores and cached certificates are unaffected. |
| Automatic firmware updates | Keep Auto Update off and check compatibility before updating manually | An update can reset Samshush changes. Samsung can still show an [OS upgrade reminder at power-on](https://www.samsung.com/sg/support/tv-audio-video/how-to-upgrade-the-os-on-a-samsung-smart-tv/). |
| OS upgrade and software update prompts | Optional `update-prompts apply` hides updater notifications through the TV's Data Provider; restore with `update-prompts restore` | The updater posts its banner through the general notification framework. Disabling notification eligibility for the four Samsung Software Update apps suppresses that banner without changing Auto Update, stopping manual update services or removing manual updates. Other notifications from those SWU apps are also hidden. Direct SWU windows and firmware updates are outside this control. |
| Automatic and scheduled firmware update checks | Optional `services update-automation apply` | Masks the SWU auto-upgrade timer, path, service and D-Bus scheduler so automatic/scheduled checks and upgrades do not run. The manual Software Update UI, core SWU service and verifier stay enabled. |
| Samsung notification service and notices | Optional `services notifications apply` and `apps apply --group notifications` | Disables the generic notification viewer, notification push service, path trigger and global network notice daemon, and blocks their native app flags. Routine banners, warnings and Samsung notices are unavailable; Home, Art, networking and manual updates stay enabled. |
| Home layout and startup | Optional native presets | An Apple TV-only row simplifies Samsung’s existing interface. The full-screen replacement below is separate; its Samsung Home fallback retains the original row. |
| Full-screen shortcut Home | Optional replacement applied | Open Apple TV, HDMI ports, Settings and Art with optional weather. Home restores tile focus on return. Back from the main row opens Samsung Home. |
| Home and Art history | Highlight Art Mode and press Up | Review up to 72 hours of local events, including Art requests and any app status or memory changes Tizen reports to Home. No diagnostic data leaves the TV. |
| Art and the Spotlight screensaver | Optional quiet hours and automatic Art Mode | Choose when full-screen Art should put the Frame in standby. To replace Samsung’s idle Spotlight screensaver with artwork throughout the day, enable `--spotlight-art`. |
| Settings, manual Art Mode, playback, browser, Netflix, networking, One Connect and DRM | Kept enabled | These provide the TV’s core functions. Preserve their shared runtimes and unrelated trust certificates. |

Most app controls disable rather than uninstall. Six packages were uninstalled
after an off-device backup; two later returned and were removed again using a
fresh backup and separate receipt. The screen-analysis model returned on a
subsequent boot and was removed with Samsung's SDK. The owner confirmed
Apple TV picture, soundbar volume, input selection and manual Art Mode still work
after the original changes. Complete removal persistence and network wake remain
unverified. This doesn’t cover every microphone input
or telemetry source. See [AGENTS.md](AGENTS.md#prove-the-outcome) for test
coverage and remaining gaps.

The optional groups `visual-analysis`, `gaming-backend`, `remote-support`,
`remote-pc`, `ai-models`, `analytics-context`, `presence-sensing` and
`optional-delivery` have passed live apply checks on the supported TV. `voice-launchers`
requires an app absent from that TV’s registry. Each group has its own recovery
journal. `service-audit` reads current services, app registrations and process
identities without launching apps or capturing media. For groups with native
helper checks, apply rolls back if a helper survives the manager shutdown.

## Home Screen (optional)

Optionally replace the default SmartHub noise with a custom home screen

![Home Screen preview with four six-hour forecasts, a rain total in inches, and the Apple TV tile selected](docs/images/home-screen.webp)

- Create a [Samsung TV signing profile](https://developer.samsung.com/smarttv/develop/tools/additional-tools/vscode/creating-certificates.html) for your TV.
- Build with `uv run --project tools tools/launchpad.py --sdk /path/to/tizen-studio --profile Samshush --output .local/launchpad-build`. Add `--weather-postcode "$TV_WEATHER_POSTCODE"` for Celsius weather. Each of the four columns shows the starting temperature, weather icon and total forecast rain in inches for its six-hour window. Your location stays in private build files.
- Use `frame.py launchpad install --widget .local/launchpad-build/Shortcuts.wgt`, then `launchpad launch`. Check Apple TV, Settings, Art Mode and Back before assigning Home.
- Run `launchpad activate --widget .local/launchpad-build/Shortcuts.wgt` to assign the Home button. `launchpad restore` returns it to Samsung Home. See [AGENTS.md](AGENTS.md#home-screen-optional) for complete commands, updates and recovery.

When building an update, use `--weather-from-widget PATH` to keep the previous
signed widget's weather settings without looking up your location again.

In Home 0.7.0, highlight **Art Mode** and press **Up** to see the
[event history](AGENTS.md#home-and-art-mode-diagnostics). Use Up and Down to browse
in TV time. Press Back to return to Art Mode's tile. The newest 128 events expire
after 72 hours. If Home is suspended or closed, it removes expired events the
next time it runs. If storage is unavailable, the history lasts only in memory.

Home records its own launches and errors plus the Tizen status changes it receives
for Art, Spotlight, Samsung Home and Software Update. A deactivation can be normal.
Home can miss events while asleep and has no access to system crash logs.
For a wake incident, also check **Support → Device Care → Self Diagnosis → Power**
if available.

An orange microphone appears to the left of the clock while the TV reports its
built-in microphone is capturing audio. Home shows nothing there when the input
is idle or its status is unavailable. The indicator requires the separately
signed [microphone status provider](AGENTS.md#home-microphone-indicator).

Home uses Samsung's source labels and HDMI-CEC names when the updated quiet-hours
worker is installed. It refreshes while Home is visible and selects artwork for
Apple TV, Blu-ray/DVD players and soundbars. HDMI 2 falls back to “Blu-ray” when
the player supplies no name. Names do not change which port a tile opens.

## Art quiet hours (optional)

On the supported Frame Pro, set a daily window in the TV’s local time. This example puts the Frame in standby when it displays artwork between 10 PM and 7 AM.

```sh
uv run --project tools tools/frame.py --tv 192.0.2.10 --callback-host 192.0.2.20 quiet-hours set --start 22:00 --end 07:00
```

Apple TV can keep playing through 10 PM. If you finish watching and switch to Art during quiet hours, the TV goes into standby. At 7 AM, a sleeping TV stays asleep until you wake it. Use `quiet-hours status` to check the schedule, repeat `set` to change the hours, or use `quiet-hours remove` to turn it off.

To open Art automatically whenever Samsung's Spotlight screensaver appears, add `--spotlight-art` to the `set` command. Outside quiet hours the artwork stays on screen. During quiet hours the worker waits for full-screen Art and then requests standby. Use `--no-spotlight-art` with the same hours to turn off the automatic switch. A new installation starts with automatic switching off. Later schedule edits retain your choice.

With quiet hours installed, the custom Home screen shows **Sleep** and **Wake** below Art Mode. Press Down from Art Mode to select Sleep, then Down again for Wake. Left and Right change the selected time by one hour. The CLI and Home use the same schedule.

## Update prompt notifications (optional)

On the supported Frame Pro, Samsung's Software Update daemon can post an upgrade banner through the general notification system even when Auto Update is off. The provider setting below suppresses notifications and pop-ups only for the four apps in Samsung's `com.samsung.tv.swu-ui` package:

```sh
uv run --project tools tools/frame.py --tv 192.0.2.10 --callback-host 192.0.2.20 update-prompts apply
uv run --project tools tools/frame.py --tv 192.0.2.10 --callback-host 192.0.2.20 services update-automation apply
uv run --project tools tools/frame.py --tv 192.0.2.10 --callback-host 192.0.2.20 services notifications apply
uv run --project tools tools/frame.py --tv 192.0.2.10 --callback-host 192.0.2.20 apps apply --group notifications
```

The separate optional groups stop automatic/scheduled updater execution and disable the Samsung notification viewer/service and global notice daemon. The core manual SWU app/service/verifier and Auto Update off/on setting are left intact. `update-prompts status` reads the effective SWU settings; `update-prompts restore` returns the four SWU app notification rows to their saved values. `services update-automation restore`, `services notifications restore` and `apps restore --group notifications` undo those separate groups. The separate `update-audit` command reads the updater services, notification settings and stored notification entries without changing them. This control does not prevent a dedicated SWU window or a firmware update from resetting the setting; see [AGENTS.md](AGENTS.md#update-prompt-notifications) for the mechanism, journal and verification limits.

## Optional package removal

`frame.py --tv ADDRESS packages check-registrations` checks whether Samsung's
Developer Mode app list contains any of the six selected AppIDs. On the tested
Frame Pro, the owner chose to remove the returned `com.samsung.tv.screen-analysis-dbmgr-nb`
package without a new backup. Samsung's native `sdb uninstall` succeeded and
the AppID disappeared from the list. The separate `packages status` check
covers installed files and processes. [Single-package procedure](AGENTS.md#single-package-removal-with-the-samsung-sdk)

`packages prepare --backup-dir PATH` disables and stops six assessed packages,
then copies their installed files, app data, registration evidence and SMACK labels
to a private backup on your computer. The TV releases its temporary copy after
the host verifies the archive and syncs both the archive and manifest to disk.
If transfer fails, `packages backup --backup-dir PATH` retries in the same
directory and preserves an existing matching backup. `packages remove --backup-dir PATH`
requires a matching backup, unchanged files and the four new service groups blocked.
It uses the native uninstaller; it does not force-delete firmware packages.
`packages status` checks registration, files and surviving processes. The optional
boot hook also checks the removal receipt after reapplying service controls.

If an assessed package returns, `packages prepare-returned --backup-dir NEW_PATH`
backs up only the returned packages in a separate attempt. Use that same directory
with `packages backup` or `packages remove`. The original receipt and backup stay
intact; status rejects incomplete attempts and checks all six packages again.

The screen-analysis manager can request a missing model when networking starts.
Boot reapplication now handles visual analysis and optional delivery first to
shorten that window. It cannot guarantee that the manager never runs before the
boot hook. The separate `samsung-service-updates` app group blocks Samsung's
service updater and has the broader tradeoff described above; removal does not
apply that group automatically.

The backup is **not a guaranteed reinstallable signed package**, and there is no
automatic package-restore command. Recovery may require original vendor packages.
Keep the private backup outside Git. These controls operate within the TV’s OS;
privileged firmware can undo them, and a firmware update or fresh reboot needs
separate verification. See [the agent guide](AGENTS.md#package-removal) for the
exact selection, required shutdown order and recovery records.

## Development

```sh
uv run --project tools ruff check tools
uv run --project tools ruff format --check tools
uv run --project tools python -m unittest discover -s tools/tests -v
node --test launcher/tests/*.test.cjs
```

[Detailed agent prompt](prompts/samsung-tv-privacy.md)

## License

[BSD 3-Clause](LICENSE) for original project code and documentation.
See [NOTICE](NOTICE) for third-party code, device payloads and firmware.

## Contributing

I'm trying a new way of accepting contributions on this repository, because the
variance in pull requests based on people's ability to prompt, review, and even
the model they're using generates a dramatic review burden. Instead:

**If you want to contribute to this, you should open an issue and concisely describe
the problem you're running into, and the feature you want to add or bug you want
to fix that solves it. If you've tested this out on a local copy, include the
concise prompt that you used, including any file changes that resolved this.**

In fact, I recommend simply copying this contributing section, or telling your
agent to follow this contribution guide when opening an issue.

**The goal here is that your problem, feature/bug, and prompt should be an input
into my agent instead, so that I can more carefully curate what gets added here
and ensure that documentation, AGENTS.md, and all tooling are moving in lockstep.**

I simply can't guarantee that a pull request is going to do all these things,
and it's often easier these days to address somebody's challenges from scratch,
or from good inputs rather than trying to review their outputs and fix them.

## Credits

I started this in mid-October after seeing [this tweet](https://x.com/lucataco/status/2111846873216553433?s=46)
from [@lucataco](https://x.com/lucataco). Getting my Frame TV to boot faster, stop
suspending volume and lose the unnecessary apps sounded great.

Then I came across [@log4j’s](https://x.com/log4j) thread on
[the spyware, adware and extremely questionable findings](https://x.com/log4j/status/2113014142600953868?s=46)
on their Samsung TV. That pushed me to see how far Astra could get rooting my TV
over the network. It turns out: pretty far!
