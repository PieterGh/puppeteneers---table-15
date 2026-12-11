# Puppeteneers

<!-- tags -->
[![SIK](https://img.shields.io/badge/SIK-Light%20Gray?color=D3D3D3)](https://developers.snap.com/spectacles/spectacles-frameworks/spectacles-interaction-kit/features/overview) [![Spatial UI](https://img.shields.io/badge/Spatial%20UI-Light%20Gray?color=D3D3D3)](https://developers.snap.com/spectacles/spectacles-frameworks/spectacles-interaction-kit/features/overview) [![Hand Tracking](https://img.shields.io/badge/Hand%20Tracking-Light%20Gray?color=D3D3D3)](https://developers.snap.com/spectacles/spectacles-frameworks/spectacles-interaction-kit/features/overview) [![Physics](https://img.shields.io/badge/Physics-Light%20Gray?color=D3D3D3)](https://developers.snap.com/lens-studio/features/physics/physics-overview) [![Prefabs & Instantiation](https://img.shields.io/badge/Prefabs%20%26%20Instantiation-Light%20Gray?color=D3D3D3)](https://developers.snap.com/lens-studio/features/objects-and-assets/prefabs) [![Scripting](https://img.shields.io/badge/Scripting-Light%20Gray?color=D3D3D3)](https://developers.snap.com/lens-studio/features/scripting/scripting-overview)
<!-- /tags -->

## Overview

**Puppeteneers** turns any wall in your room into a little Brussels puppet theatre. Find a wall, place the theatre
on it, open the curtains, and you become the puppeteer: your right hand holds the control bar and your fingers pull the
strings of a marionette that performs on the stage.

You can simply play with the puppet in **Experience Mode**, or switch to the **Obstacle Dodge** game, where medieval
obstacles and crows rush across the stage and your puppet has to jump or sidestep them for points.

> **NOTE:**
> This project only works for the SPECS platform.

## Features

- **Wall placement:** the lens scans the room, finds a flat wall and places a toy theatre (about 1.1 m wide) flush
  in it. The stage
  continues "into" the wall, and the curtains open to reveal the puppet.
- **Hand puppeteering:** the puppet is a real physics doll (jointed limbs, cloth or flaps for the clothes) hanging from
  strings.
  - **Palm:** moves the puppet along the stage; hand yaw, roll and pitch turn, tilt and lean it.
  - **Thumb and pinky:** pull the puppet's two hands. These are tuned to be very sensitive, so even a small finger
    movement lifts an arm.
  - **Flick the hand upwards:** makes the puppet jump.
  - A second copy of the puppet hangs from your hand with visible strings, so you can see what your fingers are doing.
- **Character selection:** five puppets to play with: **Toone**, **Jester**, **Princess**, **Witch** and **Monster**.
  Pick one from the menu at any time: the panel shows a portrait of each puppet, stays open after you choose, and the
  selected one is highlighted, so you can try them out one after the other.
- **Learn Mode:** a virtual puppetry instructor ("Master Jester") guides you through five lessons, each one recognised
  from your real hand movement, with a progress bar and a checklist:
  1. **Bring it to life**: raise your hand to lift the puppet.
  2. **Make it wave**: move your thumb to control one arm.
  3. **Make it walk**: move your wrist gently across the stage.
  4. **Take a bow**: tilt your hand to make the puppet bow.
  5. **Your first performance**: combine everything in a short four-act scene, ending with "BRAVO!".
- **Start menu:** appears beside the theatre (not in front of the stage) once the curtains are open:
  - **Learn Mode**: the guided tutorial.
  - **Obstacle Dodge**: start the obstacle game.
  - **Tomato Dodge**: survive the crowd's tomatoes.
  - **Experience Mode**: just play with the puppet.
  - **Character selection**: choose your puppet.
- **Tomato Dodge:** an invisible crowd in front of the theatre throws tomatoes at your puppet. A dark-red marker on the
  stage floor shows where each one will land, so sidestep or jump. Every hit costs health (shown on the health bar), and
  your score is how many seconds you survive. Tomatoes get faster and more frequent over time, and your best time is
  saved.
- **Obstacle Dodge game:**
  - Medieval obstacles (barrels, stone walls with battlements, spike fences, hay bales, banner poles) slide in from the
    right and speed up over time.
  - Crows fly across the stage at head height: do not jump into them.
  - Score comes only from dodging: 10 points per obstacle (+5 if you jumped it), 15 per bird, with a streak
    multiplier of up to x5. A floating "+points" pops up above the puppet each time you score.
  - A hit freezes the scene with a burst of debris, a shaking "OUCH!" and the score board flashing red, then shows the
    game-over menu. Your best score is saved.
- **Living theatre:** the two oil lamps flicker with their own flames, halos and warm point lights.

## How to play

1. Look around until the lens finds a wall, then pinch (or click in the Lens Studio Preview) to confirm the theatre
   position.
2. Pinch again to open the curtains.
3. Hold up your **right hand**. The puppet follows it.
4. Use the menu on the left of the theatre to choose **Character selection**, **Experience Mode** or **Obstacle Dodge**.

## Project structure

```text
Assets/
├── Scripts/              Theatre: wall detection, placement, curtains, flames, model theatre, build version
├── Marionnette/          Puppet physics and hand control
│   └── Scripts/          PantinToone (physics doll), RightHandPuppetStrings (hand -> strings), MainsMarionnettiste
├── bouffon/ princesse/   The four extra puppets (Jester, Princess, Witch, Monster): meshes, 512x512 atlas, material
│   sorciere/ monstre/
├── ObstacleDodge/
│   ├── Audio/            Sound effects
│   ├── Textures/         Character portraits for the selection panel
│   └── Scripts/
│       ├── ObstacleDodgeGame.ts   The game logic (modes, spawning, collisions, score). Component on the scene.
│       ├── DodgeUi.ts             ALL on-screen UI: menu, character panel, score board, health bar, game over.
│       ├── DodgeEffects.ts        Floating "+10" popups and the debris burst.
│       ├── LearnMode.ts           Learn Mode: the five lessons and how each movement is recognised.
│       ├── LearnUi.ts             Learn Mode panel (instructor, speech, progress, checklist).
│       ├── ButtonStyle.ts         Carved wooden-plaque look of every button (depth, grain, hover/press feedback).
│       ├── UiBlocks.ts            Small helpers for building panels (board, text, picture, button).
│       ├── DodgeSound.ts          Plays the sound effects.
│       ├── DodgeStorage.ts        Saved best scores.
│       └── MedievalObstacleMeshes.ts, BirdMeshes.ts, TomatoMeshes.ts   The 3D shapes
├── theatre_toone/        Theatre materials and textures
├── theatre_grandplace_leger.glb   The theatre model
└── Scene.scene           The only scene
```

### Key scripts

| Script | What it does |
|---|---|
| `Scripts/TooneMilestone.ts` | Entry point: finds and validates a wall, drives the experience phases (search, placement, reveal, performance). |
| `Scripts/ModelTheatre.ts` | Builds the theatre model flush in the wall, with the wall cut-out, curtains and lamp flames. |
| `Scripts/QuinquetsRealistes.ts` | Flickering flames, halos and warm lights for the two oil lamps. |
| `Marionnette/Scripts/PantinToone.ts` | Turns an imported puppet model into a jointed physics doll with cloth or flaps. |
| `Marionnette/Scripts/RightHandPuppetStrings.ts` | Reads your right hand, drives both puppets, draws the strings, switches character. |
| `ObstacleDodge/Scripts/ObstacleDodgeGame.ts` | The game logic of Obstacle Dodge and Tomato Dodge. |
| `ObstacleDodge/Scripts/DodgeUi.ts` | Every panel and button of the dodge games. |
| `ObstacleDodge/Scripts/DodgeEffects.ts` | Popups and debris. |

## Working on the UI

All the UI of the dodge games is in `Assets/ObstacleDodge/Scripts/DodgeUi.ts`. It does not know the game rules:

- The game tells it what to show with a few methods: `showMenu()`, `showCharacters()`, `showPlaying(kind)`,
  `showExperience()`, `showGameOver(title, sub)`, `setScoreText(text)`, `setScoreColor(color)`, `setHealth(0..1)`.
- The UI tells the game what the player pressed through the `DodgeUiHandlers` interface at the top of the file
  (`onObstacleDodge`, `onTomatoDodge`, `onExperienceMode`, `onChooseCharacter`, `onRetry`, `onMenu`, `onButtonPress`).
- Positions, sizes, colours, texts and button labels are all in that one file (`buildMenu`, `buildCharacterPanel`,
  `buildScoreBoard`, `buildGameOverPanel` and the small `make...` helpers). Sizes are in cm in theatre space.
- The game connects the two in `createUi()` in `ObstacleDodgeGame.ts`. Add a new button by adding a handler there.

## Adding another puppet

1. Import the model so it has the same hierarchy as the existing ones (`Tete > Torse > Bras / Cuisse ...`).
2. Resize its texture atlas to 512x512 and make sure its material does **not** use `ENABLE_VERTEX_COLOR_BASE`
   (the rig uses vertex colours as cloth markers).
3. In the scene, duplicate `Marionnette_Toone` and `Marionnette_Toone_Floor`, swap their `Modele` child for your
   model, and point each `PantinToone`'s `modele` input at it. Name them `Marionnette_<Name>` and
   `Marionnette_<Name>_Floor`.
4. Add `["Label", "Name"]` to the `CHARACTERS` list in `RightHandPuppetStrings.ts`.

## Performance notes

- All puppet texture atlases are 512x512 with mipmaps off.
- Only the selected puppet pair is active; the others stay disabled and are not simulated.
- Puppet clothes use articulated flaps instead of the real-time cloth solver, which was the main per-frame cost.
- Obstacles, birds, score popups and debris are pooled and reused, nothing is created per frame during play.

## Prerequisites

- **Lens Studio**: v5.25+
- **SPECS OS Version**: v7.0+
- **SPECS App iOS**: v1.7+
- **SPECS App Android**: v1.7+
- Packages (already in the project): Interaction Kit, UI Kit, Icons, Motion.

**Note:** Ensure Lens Studio is [compatible with SPECS](https://developers.specs.com) for your SPECS device and OS
versions. You can download the latest version of Lens Studio from [here](https://lensstudio.com).

## Getting started

To obtain the project folder, clone the repository.

> **IMPORTANT:**
> This project uses Git Large Files Support (LFS). Downloading a zip file using the green button on GitHub **will not
> work**. You must clone the project with a version of git that has LFS.
> You can download Git LFS [here](https://git-lfs.github.com/).

Open `BaseTemplate.esproj` in Lens Studio. If you encounter issues in the Logger Panel, please ensure your Lens Studio
environment is set up for [SPECS](https://developers.snap.com/spectacles/get-started/start-buiding/preview-panel).

## Testing the Lens

### In Lens Studio Editor

Use the [Interactive Preview Panel](https://developers.snap.com/lens-studio/lens-studio-workflow/previewing-your-lens#interactive-preview)
to preview the scene. Click to place the theatre and to open the curtains. Without a tracked hand, a demo hand moves the
puppet for you.

### On SPECS device

To install your Lens on your device, refer to the guide provided
[here](https://developers.snap.com/spectacles/get-started/start-buiding/test-lens-on-spectacles).

## Design guidelines

Designing Lenses for SPECS offers all-new possibilities to rethink user interaction with digital spaces and the physical
world. Get started using our
[Design Guidelines](https://developers.snap.com/spectacles/best-practices/design-for-spectacles/introduction-to-spatial-design).

## Support

If you have any questions or need assistance, please don't hesitate to reach out. Our community is here to help, and
you can connect with us and ask for support [here](https://www.reddit.com/r/Spectacles/).

## Contributing

Feel free to provide improvements or suggestions or directly contribute via pull request. By sharing insights, you help
everyone else build better Lenses.
