# Lab diagram symbol reference

The shared catalog is `static/diagram-catalog.json`. Its stable kind and port IDs
are used by both Python validation and the SVG renderer. Artwork and port positions
can improve without replacing saved nodes or disconnecting their wires.

UE5 presets are editable teaching diagrams. Names and common pins follow Epic's
documentation; they are not importable Unreal assets or a complete node API.
Execution pins are white chevrons, with separate colors for common data types.
Material and landscape expressions have data pins only. Advanced/conditional pins
and property editors are omitted. Input Action value types depend on the project's
asset; LandscapeLayerBlend starts with example Grass/Rock layers. Teachers can
rename pins, add pins, or use the generic Blueprint node for another configuration.

| Palette | Presets | Epic reference |
| --- | --- | --- |
| Events & flow | Event BeginPlay, Event Tick; Branch, Sequence, Delay | [Events](https://dev.epicgames.com/documentation/en-us/unreal-engine/events-in-unreal-engine), [Flow Control](https://dev.epicgames.com/documentation/unreal-engine/flow-control-in-unreal-engine) |
| Player & input | Get Player Character, Get Player Controller, Enhanced Input Action | [Get Player Character](https://dev.epicgames.com/documentation/unreal-engine/BlueprintAPI/Game/GetPlayerCharacter?lang=en-US), [Actor input](https://dev.epicgames.com/documentation/en-us/unreal-engine/setting-up-input-on-an-actor-in-unreal-engine), [Enhanced Input](https://dev.epicgames.com/documentation/en-us/unreal-engine/enhanced-input-in-unreal-engine) |
| Movement | Add Movement Input, Jump, Stop Jumping, Launch Character | [Character movement](https://dev.epicgames.com/documentation/unreal-engine/coder-03-configure-character-movement-with-cplusplus-in-unreal-engine?lang=en-US), [Jump](https://dev.epicgames.com/documentation/en-us/unreal-engine/BlueprintAPI/Character/Jump), [Launch Character](https://dev.epicgames.com/documentation/unreal-engine/BlueprintAPI/Character/LaunchCharacter) |
| Collision & traces | On Component Begin/End Overlap, Line Trace By Channel | [Component overlap setup](https://dev.epicgames.com/documentation/en-us/unreal-engine/setting-up-input-on-an-actor-in-unreal-engine), [Traces](https://dev.epicgames.com/documentation/unreal-engine/traces-in-unreal-engine---overview?lang=en-US) |
| Transforms & math | Get Actor Location, Make Vector | [Get Actor Location](https://dev.epicgames.com/documentation/en-us/unreal-engine/BlueprintAPI/Transformation/GetActorLocation), [Vector API](https://dev.epicgames.com/documentation/en-us/unreal-engine/BlueprintAPI/Math/Vector/MakeVector) |
| Debug & utilities | Print String | [Print String](https://dev.epicgames.com/documentation/en-us/unreal-engine/BlueprintAPI/Development/PrintString) |
| Materials / textures, parameters, math, output | TextureSample, TextureCoordinate, ScalarParameter, VectorParameter, Multiply, LinearInterpolate, Material Output | [Expression reference](https://dev.epicgames.com/documentation/unreal-engine/unreal-engine-material-expressions-reference), [Parameters](https://dev.epicgames.com/documentation/en-us/unreal-engine/material-parameter-expressions-in-unreal-engine), [Material inputs](https://dev.epicgames.com/documentation/en-us/unreal-engine/material-inputs-in-unreal-engine) |
| Landscape | LandscapeLayerCoords, LandscapeLayerBlend, LandscapeLayerSwitch, LandscapeLayerWeight | [Landscape expressions](https://dev.epicgames.com/documentation/en-us/unreal-engine/landscape-material-expressions-in-unreal-engine) |

Programming symbols have inline parameter boxes and expanding bodies. A Program
container holds a stack; loops, conditions, functions and classes contain nested
statements. Drag blocks into a body or expression box, or use the function chooser
beside a value. Moving a container carries its descendants; pull a child away to
detach it. Basic is the default palette; Advanced adds OOP, built-ins, exceptions,
imports, decorators, and custom Python statement/expression/body blocks.

Show Python and Code viewer contain an editable source pane with the account's IDE
syntax colors and a bounded Shell. Valid typed Python updates blocks; incomplete
or invalid text stays saved with the last valid graph. Run/Stop and stdin use the
existing IDE execution connection and restrictions. Follow-up buttons insert related
blocks beside or inside their parent, as appropriate. The expression chooser is
grouped and color coded. Adding blocks leaves the camera in place; dragging shows a
snap preview and attaches on release.

Open in IDE checks syntax without execution, saves a diagram-named Home `.py` file through ordinary
workspace APIs, and opens the existing IDE. Different existing contents receive
a numbered copy. Only the normal IDE runner executes Python. Return to blocks
restores the same report/server connection; IDE edits stay in the Python file.
Module output orders imports, classes, functions, then procedural statements.
Common block punctuation and tab indentation are generated. Values still use quoted
strings, `True`/`False`, numbers, bracketed lists and typed variable names. Rare
syntax can be entered in Advanced custom blocks. The class owner can enable
Python-only diagrams in Eagle Lab settings; existing non-code elements are retained.

PC artwork uses ATX socket positions from the catalog; rack gear retains the same
bottom-numbered U slots and occupancy rules. Port drawings distinguish Ethernet,
SFP/fiber, IEC, ATX, fan, SATA, USB and display connectors. Endpoint decorations are
independent at each end, always oriented along the final nonzero wire segment.
Connected rack jacks instead show a compact seated plug and short strain relief.
Routes respect the exit direction of both plugs and use rounded cable bends.
Mounted cables run through shared rails beside the rack; coincident wire segments
become thicker with a cable count. Repeated taps cycle the individual wires.
Automatic non-rack paths try clear corridors around other symbols. Explicit bends
preserve the user's route.
All nine computer components use native vector illustrations in
`static/js/diagram-components.js`, with a shared palette and outline style. The
server front and back match the rack equipment; its name is simply **Server**.
Connectors retain distinct HDMI/DisplayPort shapes, keyed ATX cavities, USB-A/USB-C,
Ethernet contacts, SATA L-keys and rear IEC inputs. The PSU is a head-on connector
panel with exactly two rows of twelve ATX24 contacts. The motherboard socket and
component mounts use the shared catalog coordinates. There are no raster assets
or image-loading dependencies.

Rack height is adjustable from 1 to 60 U. Properties can independently hide the
top and bottom horizontal supports. Existing equipment remains in its numbered
bottom U slot and cannot be truncated when shortening the rack.
Rack equipment has front/back views, with power connections only on the back.
The rack-wide selector switches mounted equipment together. Wires persist when
their ports are on the hidden side. The server has eight horizontal front drive
carriers and a rear panel with network/management/USB/video and two separately
patchable PSU inputs. Existing kind, port and mount IDs remain compatible.

Python templates include the built-in functions and types listed in the
[Python 3.12 built-in reference](https://docs.python.org/3.12/library/functions.html),
plus blank variables, values, literals, operators, control flow, function/class
blocks, file and collection methods, exceptions and imports. Templates use empty
parameters rather than filled-in example programs. Customized legacy labels are
preserved as advanced source. Python generation belongs to `diagram-program.js`;
the diagram itself remains bounded JSON, and UE5 symbols remain non-executable.

Expanding any symbol category opens all subcategories. The search-adjacent hint
has been removed. Mouse-wheel input zooms at the cursor and the middle button
pans over any diagram content, including while wiring. Touch pan/pinch remain.
The canvas accepts signed coordinates up to one million units in each direction;
node, wire and byte limits remain unchanged.

All text, including internal hardware legends, Blueprint pins and wire labels,
uses black lettering with a white outline. This is embedded in the SVG itself,
so transparent PNGs, SVG exports and printed reports share the same appearance.

Logical network symbols are separate from rack equipment: switch, router, Layer 3
switch, bridge, hub, VPN gateway, load balancer, DNS, subnet, VLAN, NAS and printer.
Fences are bounded resizable background boxes with top-left title badges, not
parent containers. Node and wire labels support saved offsets, rotation and text
sizes up to 96. Free text has explicit hit areas and resize/rotation handles.

PNG export rasterizes the same self-contained SVG used for reports, with no grid
or canvas fill. It includes all content and a small transparent margin, at up to
2× resolution, limited to 8192 pixels per edge and roughly 24 megapixels. No external
images, fonts, SVG uploads or libraries are needed for export.

Rack patch panels have 24 evenly spaced individual keystone jacks on the front
and mirrored, numbered IDC terminals on the back. Stable ETH1-24 and REAR1-24 IDs
retain existing saved connections. Switches use stacked eight-jack banks, status lights,
and four SFP uplinks; routers distinguish WAN/LAN ports. Removing either rack support
removes the backplate while preserving rails and U guides.

New rack wiring uses six solids, followed by every unordered pair of those six
colors plus white and black (28 pairs), then repeats. White/black are excluded
from automatic solids. Properties supports manual solid/striped colors and fine
weights down to 0.5. Legacy saved colors remain unchanged. Shared paths use tightly
packed strands capped at 12 drawing units, without a background jacket. Every
member is drawn; selecting one raises its full route for tracing. A slight black
outline keeps pale wires visible. Display offsets do not rewrite source bends.
Expansion caps retain original paths for extremely fragmented manual geometry. Larger screen-sized connector
and bend targets resolve dense ports by distance instead of SVG stacking order.
Drag a segment perpendicularly to shift it while its endpoints stay connected.
Double click/double tap adds a bend, and Add bend in Properties supports touch and
keyboard use. Explicit manual bends keep control of the route.

Collapsing the outer Python blocks category changes the canvas to reading mode:
filled parameters and nested blocks remain visible, while editing fields, empty
rows and buttons are hidden. Reopening restores editing with the same graph,
source and viewport. Program interiors use pale block-color tints and continuous
left accents below the rounded header.

Rack geometry and common equipment family
-----------------------------------------

`static/js/diagram-rack.js` renders all rack faces with a shared chassis finish,
folded ears, fasteners and teal identity strip. The catalog keeps a 372-unit
19-inch panel width and a 34.26-unit U pitch (1.75 inches), with 0.62 units of
panel clearance. Hole centers are 18.312 inches apart; each U repeats the EIA
three-hole pattern. The rack frame represents the wider cabinet surrounding the
19-inch equipment panels. Front/rear views share the same mount geometry.

Geometry references: [Eaton rack basics](https://assets.tripplite.com/white-paper/rack-basics-white-paper-230v-en.pdf)
and [IMAO IEC60297 dimensional outline](https://www.imao.com/files/en/pdf/technicaldata-outline_of_eastern_19-inch_rack_standard-e.pdf).
The [Cisco Catalyst front/rear panel reference](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst1000/hardware/installation/24_48_port_hig/b_c1000_24_48_hig/product_overview.html)
informs the separate access-port banks, uplinks, indicators and rear service/power
layout. These are generic Eagle teaching symbols, rather than exact vendor models.

Mounted gear retains stable bottom-U and connector IDs. Old absolute mounted
positions are recomputed at the calibrated pitch by both JS and Python. Free
symbols keep their positions; attached wires follow their connector coordinates
and manual bends remain saved. The 2U server has eight drive carriers and separate
rear redundant PSU modules. UPS and PDU rear panels distinguish input inlets from
output receptacles; no power socket is drawn on the front.

Patch-panel labels are a single optional `portLabels` map keyed by physical port
number, shared between front ETH and mirrored rear IDC terminals. Keys are 1-24;
values are single lines of at most 32 characters. Label clicks/taps and keyboard
Enter open an editor with save/cancel/default-number actions. Stored endpoint IDs
stay fixed. Switch/router Ethernet and SFP indicators light when connected in the
diagram; these are connection indicators, not simulated traffic. The server label
is also drawn on its front asset plate, with the full name retained in its title.

`diagram-cables.js` generates cable identities and self-contained SVG strokes.
Two-color bands follow path length; masks preserve dashed/dotted gaps. Paint IDs
are unique to each render and the masks use explicit user-space bounds. PNG,
SVG, report and print views share the same strokes and escaped label text.

Clean cable views and tracing
----------------------------

`diagram-wire-view.js` separates display from saved topology. Adjacent front-facing
patch panels, switches and routers use short curved cords. Manual bends, rear ports
and longer routes keep their original paths. Crossing gaps are transparent SVG
masks, bounded to 32 per wire and 512 per render. Colors, stripe patterns and seated
connectors are retained. Curve editing starts from the visible cord; restoring
Automatic right-angle route removes explicit bends and restores automatic display.

Clean view is the default: longer automatic rack connections have colored endpoint
leads and dark, thicker shared routes labeled with cable counts. Detailed wiring
restores the compact individual strands. Explicit labels and manual paths remain
visible. Changing view does not modify JSON, save revisions, undo history or camera.
Reports use Clean; SVG/PNG exports use the selected view; backups retain complete
source data. No backend/schema change is needed for this presentation preference.

Mouse hover previews a connected port/cable's complete route, with endpoint rings
and source/destination text. Touch or keyboard selection pins the same trace;
other cables fade. Clear/Escape removes it. Read-only views support the same
inspection. The overlay does not replace the base SVG or alter server sessions.

Electrical devices and circuits
------------------------------

`diagram-electrical.js` owns the data-only simulation; `diagram-electrical-art.js`
draws native SVG equipment in the existing Eagle style. Panels have a metal open
enclosure, insulated backpan, interleaved bus fingers, neutral and ground bars,
12 numbered bays and a two-pole main. Breaker load screws face the outer wiring
channels. Their molded cases, ratings, linked two-pole handles and red trip windows
are drawn separately from connector hit areas. The lamp has a round mounting base.
These are generic teaching symbols, not vendor CAD or scale installation drawings.

The current 12-position panel uses catalog-controlled breaker origins and a
110:42 face ratio, with the line side at the center and load screws at the outer
gutters. Bus conductors are behind an insulated spine; only alternating mounting
stabs appear in empty bays. Neutral/ground bars and their service bonds sit beside
the breaker assembly. Case labels and ON/OFF markings use ordinary printed ink,
without the halo applied to diagram annotations. A breaker's editable Face label
is printed on its label patch, and its rating remains separate.

NM entry ports use `media: romex`. A jacket joins corresponding breakout ports
(`NM1_BK`, `_WH`, `_G`, optionally `_RD`) across its endpoints. Exposed conductors
are not automatically bonded to device screw terminals. They use ordinary
`media: electrical` wires, so wrong connections, open neutrals and shorts remain
possible. Entry-to-terminal and AC-to-terminal connections are rejected. Deleting
a jacket removes its associated conductor terminations. A red conductor requires
three insulated conductors; three-way pairs and 240 V outlets select this default.
No nested arbitrary HTML, scripts, URLs or executable circuit descriptions exist.

Cable breakouts occupy distinct per-entry bays, with a full color/role caption on
each lead row. Device rows have 32-unit pitch and panel rows 22-unit pitch; the
panel's twelve bays do not overlap even with red conductors exposed. Existing
node/port identities remain unchanged as shared catalog geometry is updated.
`diagram-electrical-routing.js` sends jackets outside the enclosure and annotation
space, then routes inner conductors through separated gutters. It avoids the
center bus and adjacent breaker faces. Electrical leads/jackets retain individual
strokes rather than generic bundle count captions; manual bends stay authoritative.

White neutral and ground ports marked `multi` in the trusted catalog accept
branches. Saved endpoint data cannot override capacity on hot, traveler, AC or
network ports. Mechanical switches expose a labeled neutral splice, not a neutral
switch contact. Common only selects a traveler. Complete feed/traveler/load NM
circuits are checked in all four switch combinations, with crossed travelers,
reversed cable drawing directions and shared return connections.
Pointer movement is distinguished from a click: the smaller switch handle toggles
on release, while dragging anywhere on the device (including the handle) only moves it.

Edited bends snap to the 20-unit world grid; untouched imports and connected
endpoints retain their coordinates. Click selects a bend, Delete/Backspace or its
red X removes that bend, and undo restores it. Keyboard arrow steps follow the grid.

The service is ideal 120/240 V split-phase, with neutral/ground bonded in the main
panel. Switches have two contacts; three-way switches select common to T1 or T2.
Each breaker connects its incoming and load terminal(s), with mounted two-pole
breakers spanning opposite legs. A bounded graph detects energized loads and
fault paths. A short trips the breaker(s) in that path, leaving independent
same-phase branches supplied. Unprotected bus faults trip the main. Tripped
breakers reset to OFF before ON and immediately retrip if the fault remains.
Lamp watts drive simple steady-state branch overloads and the 100 A main's per-leg
total. Wire resistance, series
load sharing, thermal curves, wire ampacity and GFCI/AFCI are outside this model.
Simulation is local and has no timers or runner/server execution. Switch states
and ratings persist through the existing account/revision-checked diagram APIs.

AC cords on rack gear/outlets are solid black, at least four units wide, with
opposite-device name tags at both ends. Their topology and rail routing remain
unchanged. Data cable color cycles and DC component cables remain independent.
The duplex has two AC outlet ports in addition to its screw/NM ports and appears
in both the electrical family and Rack equipment / Power. Plugging a rack device
into an electrically supplied duplex also propagates its supplied state through
PDU/UPS outputs; batteries and rack appliance wattage are not simulated.

Connector targets are enlarged in screen coordinates while nearest-port geometry
resolves overlapping hit regions. Wiring messages use a stable header width so
touch coordinates remain valid when a long hint replaces Ready. Keyboard controls
retain focus after state redraws; WebKit's retargeted compatibility click is
suppressed until the next pointerdown when it escapes the canvas.

Reference anatomy and behavior:

- [Eaton BR/CH loadcenter installation illustrations](https://www.eaton.com/us/en-us/products/low-voltage-power-distribution-control-systems/loadcenters/loadcenter-and-circuit-breaker-installation-tips.html): center line-side bus stabs, outer load side and neutral-bar placement.
- [Leviton single-pole/three-way terminal diagrams](https://leviton.com/content/dam/leviton/residential/product_documents/instruction_sheet/5601-5603-Instruction-Sheet_EnFrSp.pdf): common, travelers and grounding terminal identity.
- [Leviton 14-30 outlet](https://leviton.com/content/dam/leviton/residential/product_documents/instruction_sheet/55054_Instruction_Sheet_EnFrSp.pdf): X/Y line, W neutral and separate equipment ground.
- [Southwire NM-B conductor construction](https://www.southwire.com/wire-cable/building-wire/romex-sup-sup-brand-simpull-sup-sup-copper-type-nm-b-cable/p/28828269): insulated conductors plus bare copper ground.
- [Eaton toggle/reset behavior](https://media.distributordatasolutions.com/eaton/2019q2/e5b13a2132a32a21d2179ee1b88c37e0105fe3ff.pdf): off/reset before reclosing after a trip. The teaching red fault window is an application convention.
