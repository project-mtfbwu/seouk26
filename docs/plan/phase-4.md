# Phase 4: Groups (reference: Apple Notes)

## Data
- A folder is an encrypted row of kind `folder` (`title` = name, `parentId` = parent, one sub-level),
  synced and merged exactly like a note. The server cannot tell a folder from a note.
- Items gain `folderId`, `pinned`, `archived` (inside the ciphertext).
- Deleting a folder deletes its subfolders and unfiles their items; items are never deleted with it.

## Build
- `src/lib/groups.ts` (pure, unit-tested): folder tree, folder path, Apple Notes date buckets
  (Pinned, Today, Yesterday, Previous 7 Days, Previous 30 Days, month, year), sort (edited / created / title),
  folder contents (with subfolders).
- Store exposes `folders` separately; `notes` never contains folders.
- Notes screen: tabs All · Starred · Archive · Trash; Folders section with counts and New Folder on All;
  grouped list; sort menu (kept on this device).
- Folder screen `#/folder/<id>`: subfolders, every item inside (any kind) grouped; New note here;
  ⋯ Rename, New subfolder, Delete folder.
- Detail ⋯: Pin / Unpin, Move to folder… (sheet with the tree, No folder, New folder…), Archive / Unarchive.
  Folder chip next to the date chip opens the folder.
- Archived items leave Journal, Notes, Tasks, Calendar, Tags and Search (unless `is:archived`).
- Pinned: Pinned group on top of Notes/folders; pinned task lists first; pinned journal entries on top of the Journal (X).
- Search `in:<folder>`; ⌘K `/` lists folders.

## Acceptance
1. New folder "Work" and subfolder "Clients" appear with counts.
2. Move a note to Clients from its menu: it shows in Clients and in Work (parent includes children).
3. Pin a note: it is first, under "Pinned".
4. Archive a note: gone from Notes and Search; listed under Archive; Unarchive brings it back.
5. Notes list shows date group headers; sort by Title reorders A–Z.
6. Delete "Work": folders gone, the note still exists, unfiled.
7. `in:clients` finds the note; ⌘K `/` lists folders.
8. A pinned journal entry shows on top of the Journal.
