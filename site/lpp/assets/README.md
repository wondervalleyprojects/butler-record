# LPP assets — what belongs here, and why it is empty

The stylesheets in `../tokens/` are synced verbatim from the founder's Claude Design project
**The Last Pool Party Design System**. `tokens/fonts.css` self-hosts seven faces and the
guidelines call for supplied artwork only ("never draw a new SVG dinosaur, never redraw the
mark"). Those binaries are **not in this repo yet, on purpose** — see the licensing note below.

Until they land, the type stacks fall back as the design system itself specifies:
Magical Horror -> Impact/Haettenschweiler, Coolvetica -> Helvetica/Arial. The pages are
correct in structure, colour, texture and grammar; only the display faces are stand-ins.

## Drop these in to finish the look

    lpp/assets/fonts/MagicalHorror-Regular.otf   (and/or .ttf)   the scream face
    lpp/assets/fonts/Coolvetica-Hv-Comp.otf                      poster shouts
    lpp/assets/fonts/Coolvetica-Rg-Cond.otf                      facts and labels
    lpp/assets/fonts/Coolvetica-Rg.otf                           body copy
    lpp/assets/fonts/Coolvetica-Rg-It.otf                        italic body
    lpp/assets/fonts/Coolvetica-Rg-Cram.otf                      very tight runs
    lpp/assets/fonts/HorrorTheater.ttf                           shred accent (see below)

Optional artwork, if a surface ever calls for it:

    lpp/assets/brand/mark-lifering-lockup.png                    the mark, never redrawn
    lpp/assets/illustration/herodino-raptor.png                  the commissioned mascot
    lpp/assets/photos/pool-flamingo-float.jpeg                   a treated party photo

All of these already exist in the design project. No path changes are needed — `fonts.css`
resolves `../assets/fonts/...` relative to `lpp/tokens/`, exactly as it does upstream.

## Why Butler did not copy them in

The design system's own readme flags unresolved licensing, and this repo becomes a **public
repo at the Q4 release** (response-031/042). Committing font and clip-art binaries is a
licensing act, so it is the founder's call, not Butler's:

- **Horror Theater** renders `(` and `)` as a foundry watermark glyph — it looks like a demo
  file. License it or leave it out. Nothing in these three pages uses it.
- **Coolvetica** ships as a Larabie/Typodermic family; confirm the cut's commercial terms.
- **Magical Horror** — terms unconfirmed.
- The **found dino clip art** has unknown provenance and two files carry visible stock
  watermarks. The twelve horror one-sheets in `assets/reference/` are third-party copyrighted
  art and, per the design system, must never ship inside an artifact. None are referenced here.

`assets/reference/` is deliberately absent from this tree.
