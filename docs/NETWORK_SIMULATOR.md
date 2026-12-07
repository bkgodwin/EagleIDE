# Infra Sim in The Lab

Open **The Lab → Infra Sim** to design physical networks, wire racks, and estimate wireless coverage. The landing page organizes Starter Labs, assigned labs, saved sites, scenarios and an example campus. The browser loads the editor only when a project is opened.

## Access and saving

Administrators configure **Settings → The Lab → Enable Infra Sim** and optional guest access. Class owners configure **Teacher Dashboard → The Lab**, using the shared class selector. Infra access is independent of Data Center/server access. Students need both school-wide and current-class Infra access. Teachers can privately preview labs; admins can preview while school-wide access is off.

Signed-in projects autosave to the existing account store. Switching Lab tabs or visiting the IDE preserves the open project; hidden simulation controls and coverage work are suspended. **Back to Infra Sim** returns to the library after saving. Guests download a project file to retain work. Opening a project file validates it and creates a new draft without overwriting the original.

Packet Sim has been retired. Old `/network` bookmarks redirect to the Infra tab. Historical private topology files are retained for authorized account/retention cleanup; they are not accessible through product APIs.

## Design a Wi-Fi site

Open **The Lab → Infra Sim** and choose **New Site**, a saved site, or **Northfield Learning Center** under **Example Site**. The furnished campus includes a reading garden, outdoor learning courtyard, athletics terrace, visitor parking, 14 wired APs, two desktops, and two phones.

Open the **Scenarios** folder for design challenges. **Port Adelaide Community Center** starts with an editable metric floor plan traced from the Lefevre Community Stadium drawing and calibrated to its 38.3 m gym wall. The briefing opens with the plan; use **Scenario** in the editor to read it again. There is no installed network in the starter. Save your own design under **Saved Sites**.

The community center includes a comms room, an electrical room, thick reinforced walls, furnished activity rooms, and a civic plaza with paths and parking. Find a route around the concrete or use pass-throughs where needed.

Under **Teacher Dashboard → The Lab → Infra Sim Scenarios**, select a class, choose which challenges students can start, and click **Save Infra Sim access**. New scenarios are shown by default to signed-in students in classes with Infra Sim enabled. A student enrolled in multiple classes can start a scenario if any enabled class shows it. Hiding the starter preserves students' saved projects and briefings.

1. Choose feet or meters from **Plan**. Scroll or pinch to zoom out and reveal more drawing space in every direction. Use **Pan** or hold **Space** and drag to move the view. **Fit Site** returns to the whole drawing.
2. Use **Room** to draw a rectangle. With **Wall**, drag a single wall or click successive points for a connected run, then select **Finish Wall** or press **Escape**. **Snap** aligns to the grid or a nearby endpoint. Hold **Shift** or enable **Right angles** to constrain a wall to horizontal or vertical. Choose drywall, concrete, metal, glass, wood, or brick.
3. Place **Door** or **Window** on a wall and choose its size and material in the floating inspector. Coverage uses that material wherever a signal crosses the opening. For APs, choose a ceiling or wall mount under **Equipment**. Use **Note** to label a room and **Measure** to check distances.
4. Connect an access point to a PoE switch to enable its coverage. To test an unwired AP, select it and turn on **Estimated coverage**. This preview ends when you deselect the AP. Use **Check Signal** to compare 2.4 GHz and 5 GHz, see the strongest AP and walls crossed, and check a second AP when available. Treat these values as classroom estimates.
5. Signed-in users can name a site and return to it from **Saved Wi-Fi sites**. Changes autosave, and **Save a Copy** creates a separate design. If another tab has saved a newer version, use **Save a Copy** to keep your local changes.

Click an object to open its floating inspector. The inspector closes as soon as you drag an object. Click it again to reopen its settings. Use **Plan → Find an object** for objects elsewhere on the canvas. On the keyboard, focus the canvas, move the cursor with the arrow keys, and press Enter to use the selected tool.

Use **Box Select** and drag around objects to select them. Drag a selected object to move the group, or choose **Delete Selected**. Each group move or deletion is one undoable edit. Use **Select** to open an individual object's settings.

Use **Background → Add Image** to import a PNG, JPEG, or WebP floor plan. Enter its width or choose **Calibrate with Two Points** and enter the real-world distance between them. Use **Move Image** or edit its X and Y coordinates to align it. The image stays behind the drawing and saves with the site.

- **Symbols** places top-down trees, cars, furniture, lamp posts, and parking bays at plan scale. Select one to move, rotate, duplicate, or delete it. Trees and cars add a small estimated signal loss when a signal crosses them. Other symbols are decorative.
- **Paint Bucket** colors an enclosed room from its walls, or the background when you click outside. Use **Clear Fill** to remove a color. For sidewalks, pavement, and landscape, choose **Draw Surface**, click the corners, and select **Finish Surface**. These fills have no effect on cabling or signal.
- **Export PDF** fits the entire drawing to a printable page, regardless of pan or zoom, and puts the file name, account name, and date below the diagram. The export follows the **Coverage** and **Cables** toggles and includes unsaved edits.

### Plan cabling and ISP handoffs

- Use **Equipment** to preview a device, then click to place it. Free-standing devices snap to the grid when **Snap** is on. Wall APs, keystone jacks, and ISP demarcations attach to a wall and follow it when it moves.
- The router, 48-port core switch, and 24-port switch have dedicated 10 Gb/s fiber ports. Each Ethernet LAN port supports a single 1 Gb/s connection. The 48-port switch supplies 500 W of PoE, the 24-port switch supplies 200 W, and each AP draws 20 W. A switch that exceeds its budget turns red and shuts down its links and connected APs. Open its inspector to see the warning and load. Removing enough AP load restores it automatically. The 8-port switch and router are data-only.
- Place **Keystone Jack** on a wall. Use its **BACK** port for the installed run and **FRONT** for a patch cable. The jack carries PoE through when its other side reaches a source switch.
- Place **ISP Demarcation** on a wall and choose a fictional provider. Match its fiber or Ethernet handoff to a router WAN port. The provider sets the link speed. Multiple demarcations can use separate WAN ports. CinderSky Satellite provides a 75 Mb/s Ethernet handoff for a remote site.
- Select **Cable**, choose Ethernet or fiber, and choose a source device and port. Click the plan to add bends and a destination device to choose its port. Hold **Shift** or turn on **Right angles** for horizontal and vertical bends. Select **Connect** to save the route. Select a cable to rename, recolor, drag its bends, or reroute it. Overlapping runs show a bundle count. Click a bundle to pick an individual cable.
- Concrete walls require a **Pass-through** at the crossing. Place it on the wall, then click it as part of the cable route. Each holds up to 10 cables, and pass-throughs on the same wall need 20 feet (6.096 m) between them. Select a pass-through to see which cables occupy its eight channels. Cables can cross other wall materials anywhere.

Select a device to see its connected network speed, fastest available modeled ISP path, and power status. Switches and routers use local power, jacks and demarcations are passive, and APs show whether a PoE source reaches them.

### Test clients

Place a **Desktop** and connect its Ethernet port, or place a **Phone** and select its Wi-Fi network. Phones use the best usable radio for the selected SSID. The client inspector shows link speed, VLAN, and IPv4 settings. Phones also show signal in dBm and their associated AP. Distance and barriers can reduce speed and increase packet loss.

Choose a client, router, or **google.com** in the client's **Ping target** menu and select **Start Ping**. Blue envelopes carry requests and green envelopes carry replies. Packet drops show a fading skull, and the results show the last drop reason. Pings run every half second for up to one minute. Select **Stop Ping** to see delivery, loss, and modeled round-trip time. For a quick demo, ping **STEM desktop** or **google.com** from **Library phone** in the Northfield example.

### Configure Wi-Fi and VLANs

- Select an AP and choose **Add SSID…** to name a shared network, select 2.4 GHz, 5 GHz, or both, and assign a VLAN. Each AP can broadcast up to four shared SSIDs. New APs broadcast the first SSID in the list. You can remove the built-in **Default** SSID from the project.
- Use the **SSID** menu beside **Coverage** to display only the selected network on the current map band. The signal probe and PDF export follow the same selection.
- Create named VLANs in a router's **VLANs** section. VLAN 0 represents the untagged LAN. On a 24- or 48-port switch, open **Port VLANs**, choose an Ethernet or fiber port, and enable every VLAN that should cross it. Ports start with VLAN 0. Enable the SSID's VLAN on the AP port and every managed uplink along the path to the router. For a wired client, the first enabled VLAN on its managed access port is its VLAN.

### Configure DHCP and firewall rules

- Each router serves one shared IPv4 pool across its reachable VLANs. The default gateway and subnet are `192.168.0.1/24`, with DNS `1.1.1.1` and fallback DNS `8.8.8.8`. The pool excludes the gateway, network, and broadcast addresses. The router's **DHCP** section warns when the pool fills.
- Use **Reserve as static IP** on a client with an address to keep that address across disconnects and project reloads. A dynamic client releases its address on disconnect and requests a lease on reconnect.
- The router **Firewall** matches source and destination VLANs and IPv4 addresses or CIDRs. The first matching rule wins, with unmatched traffic allowed. Same-VLAN client traffic stays local. An allowed ping can receive its reply without a separate rule. To match the simulated **google.com** target by address, use `203.0.113.10`.

## Desktop, keyboard and touch

Use pointer controls or touch gestures on the canvas, pinch to zoom, and Pan or Space-drag to move. Focus the canvas for arrow-key navigation and Enter placement. Lab tabs support Left/Right, Home and End navigation. All main actions have touch-sized hit areas; narrow screens stack library panels and allow progress tables to scroll horizontally.

## Teacher settings

Select a class in **Dashboard → The Lab**. Data Center/Simulator settings and Infra access save independently. Scenario visibility and Infra access save together; refresh and class changes retain unfinished edits. Guided lab assignment and submission limits have a save action per lab. Zero submissions means unlimited. Open **Student progress and scores** to load the class roster, Starter Lab completion, and guided lab scores. Resetting a student's attempts clears submitted answers/scores and retains their design. Class owners can preview any guided lab without affecting student grades.

## Operations

Infra projects retain their existing URLs, identifiers, schema, revisions and storage under `network_data/wifi/` (or `EAGLEIDE_NETWORK_DATA_DIR`). Permissions are rechecked on protected requests and under the account write lock. The simulator does not send traffic to real infrastructure. Initial settings avoid student-file scans; server catalogs can load without status probes. Editor code and Wi-Fi workers are loaded only on demand.

The optional `tests/lab_infra_browser_checks.mjs` starts a synthetic loopback fixture. Set `EAGLE_LAB_PYTHON`, `EAGLE_LAB_PLAYWRIGHT_MODULE`, `EAGLE_LAB_BROWSER` and optionally `EAGLE_LAB_SCREENSHOT_DIR`; set `EAGLE_LAB_TEST_ENGINE=webkit` for touch-oriented checks. No production data or servers are used.
