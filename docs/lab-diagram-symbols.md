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

Programming symbols use Python expressions and statements with stack tabs,
condition/reporting shapes, and loop/condition cavities. Nearby statements snap
below a block or into its body; moving the first block carries a joined stack.
Pull a statement away to separate it. This is a diagramming aid, not a Python runner.

PC artwork uses ATX socket positions from the catalog; rack gear retains the same
bottom-numbered U slots and occupancy rules. Port drawings distinguish Ethernet,
SFP/fiber, IEC, ATX, fan, SATA, USB and display connectors. Endpoint decorations are
independent at each end, always oriented along the final nonzero wire segment.
Connected rack jacks instead show a compact seated plug and short strain relief.
Routes respect the exit direction of both plugs and use rounded cable bends.
The motherboard, GPU and server front use transparent built-in WebP artwork;
ports and component snaps are calibrated in the shared catalog. The PSU is a
straight-on connector panel with procedural socket cavities. Its ATX24 bank is
exactly two rows of twelve contacts, with an independently placed cable snap.
See [artwork prompts and provenance](../static/diagram-hardware/README.md).

Rack equipment has front/back views, with power connections only on the back.
The rack-wide selector switches mounted equipment together. Wires persist when
their ports are on the hidden side. The server's drive-carrier front and rear
layout are based on the [Dell PowerEdge R740 technical guide, chassis views](https://i.dell.com/sites/csdocuments/Shared-Content_data-Sheets_Documents/en/aa/PowerEdge_R740_R740xd_Technical_Guide.pdf#page=12).
This is a schematic PowerEdge-style chassis rather than a model-specific inventory.
Its two rear PSU inputs are independently patchable; the original POWER port ID
remains PSU 1. The motherboard now has four DIMM sockets and detailed rear USB,
display, Ethernet and audio receptacles; the GPU has HDMI and three DisplayPorts.

Logical network symbols are separate from rack equipment: switch, router, Layer 3
switch, bridge, hub, VPN gateway, load balancer, DNS, subnet, VLAN, NAS and printer.
Fences are bounded resizable background boxes with top-left title badges, not
parent containers. Node and wire labels support saved offsets, rotation and text
sizes up to 96. Free text has explicit hit areas and resize/rotation handles.

PNG export rasterizes the same self-contained SVG used for reports, with no grid
or canvas fill. It includes all content and a small transparent margin, at up to
2× resolution, limited to 8192 pixels per edge and roughly 24 megapixels. No external
images, fonts, SVG uploads or libraries are needed for export.
