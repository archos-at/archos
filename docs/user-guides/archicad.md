# ARCHOS in Archicad

ARCHOS works inside Archicad: a palette beside your drawing shows your workspace,
and the agent can read the model you have open, show you elements in it, check it
against the building rules and prepare changes for you.

It runs on Windows with Archicad 25 to 30. macOS follows later.

## Connecting

1. Run the installer. It brings everything in one go, including the open source
   Tapir add-on, through which Archicad is read and changed. A Tapir you already
   have is left as it is; it must be version 3.
2. Start Archicad, open the ARCHOS palette and sign in.
3. Press connect. The machine then appears in your profile, where you can
   disconnect it at any time.
4. Choose which project the open model belongs to. ARCHOS remembers it.

## What you can ask

- **Read.** „Welche Türen im Erdgeschoss haben keinen Brandschutz?“ The answer
  comes from the model as it is now, unsaved work included.
- **Show.** The agent colours the elements it means in your own Archicad and dims
  the rest. Nothing in the model changes.
- **Check.** The building rules run over the open model without filing it. The
  result says what is met, what is not, and what the model does not say. It
  orients you and certifies nothing.
- **Change.** The agent prepares the change and shows every value before and after.
  It is written only when you accept it, as one step you can undo in Archicad. If
  you worked on the model in between, it is refused and prepared again.
- **File.** The open model is filed as IFC in the project, as the next revision.

## What leaves your machine

Your machine calls ARCHOS; ARCHOS cannot call your machine. Only what a question
needs is sent: the rows it asks for, or the whole model as IFC when you check or
file it. ARCHOS keeps prepared changes and the last check, for you alone, and deletes
what it read. A model you file is a document of the project, like any other.

Tapir can be used by other programs on the same machine, with or without ARCHOS.

## When it does not connect

| You see | Do |
|---|---|
| Tapir is missing | Run the installer again |
| Tapir is too old | Update Tapir to version 3 |
| The connection is gone after disconnecting | Press connect in the palette |
| A change says it is not known whether it was written | Look at the values in Archicad, or ask the agent to read them. It is not sent a second time |
