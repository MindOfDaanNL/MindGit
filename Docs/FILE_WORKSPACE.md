# Repository File Workspace

MindGit's file workspace is opened from a repository card or its detail page. It works only inside a repository owned by the signed-in user; it is not a general server filesystem browser.

## Capabilities

- Browse files and folders lazily; large directories are paginated.
- Open and edit UTF-8 text files with CodeMirror syntax highlighting.
- Create files in an existing repository folder, rename files, and delete files.
- Save changes directly to the repository working tree. Git status, diff, staging, commit and sync remain available from the repository page.
- Use the same actions on a repository assigned to an online agent.

Files larger than 1 MB, binary files and symlinks are not editable. `.git` is not shown or accessible. Directory symlinks are not followed. Each write includes the SHA-256 hash seen when the file was opened; if the on-disk file changed in the meantime, MindGit refuses the save and asks the user to reload it.

## Agents

Agent file operations use additive messages on protocol 1.0. An agent must advertise the `file_workspace` capability; agents without it show an update-required message instead of timing out. Install or update the agent package shipped with MindGit (currently version 2.0.12) and reconnect it.

Agent writes are serialized with other mutating tasks. If a sync or another write is already running, the editor reports that the agent is busy; retry after that task finishes.

## Implementation notes

- Filesystem operations are scoped to a repository path resolved from the user's repository row. The browser sends relative paths, never absolute server paths.
- File contents are not stored in MariaDB. Audit and sync logs record the repository-relative path and action, not file contents.
- Saving uses a same-directory temporary file and atomic rename, preserving the existing file mode. The expected hash prevents stale edits from silently replacing a newer version.
- New files and deletes are ordinary working-tree changes; deleting untracked data is not recoverable through Git, so the UI asks for confirmation.

