# Dynamic Tables development

This document describes the repository-local development environment. It is deliberately independent of any particular WordPress installation or workstation path.

## Requirements

- Git
- The Node.js major version specified in `.nvmrc`
- npm
- PHP
- Composer
- A WordPress installation for runtime and integration testing

The repository does not need to reside under `wp-content`. A WordPress site can expose the checkout at `wp-content/plugins/dynamic-table-blocks` through a Windows directory junction or an equivalent link on another operating system.

## Provision a checkout

From the checkout root, compare the Node version in `.nvmrc` with the version active in your shell.

```powershell
Get-Content .nvmrc
node --version
```

Use the Node.js major in `.nvmrc` for local development. GitHub Actions selects its own Node.js version for release builds. If you use NVM for Windows, find an installed version in the required major with `nvm list`, then activate it with `nvm use <version>`. If needed, install it first with `nvm install <version>`.

Install the dependencies for this checkout.

```powershell
npm ci --include=dev
composer install
```

`node_modules` and `vendor` are ignored and are not shared between Git worktrees. Run both installation commands in every newly created worktree.

### Refresh a checkout after a merge

Git brings in committed changes to dependency manifests, lockfiles, and `.nvmrc`. Each checkout uses the Node version active in its shell and its own installed dependencies.

1. Check `.nvmrc` and `node --version` in the checkout that received the merge. If the versions differ, activate the version in `.nvmrc` using the steps above.
2. Run `npm ci --include=dev` if `package.json` or `package-lock.json` changed, or if `node_modules` is missing or stale. This reinstalls the dependencies from the lockfile, including the development packages needed for the build.
3. Run `composer install` if `composer.json` or `composer.lock` changed, or if `vendor` is missing or stale.

After an npm reinstall, `npm ls --depth=0` reports missing or invalid top-level dependencies. Run `npm run build` to verify compilation. In PowerShell, `$LASTEXITCODE` immediately after the build shows its exit code. A value of `0` means the build succeeded.

## JavaScript and CSS commands

```powershell
npm start
npm run build
npm run lint:js
npm run lint:css
npm run format
npm run plugin-zip
```

`npm start` is a long-running build watcher. Run it from the checkout currently connected to the WordPress site. Generated build files, including source maps, may change while it is running.

## PHP coding standards

Composer installs PHP_CodeSniffer, WordPress Coding Standards, and PHPCSUtils. This repository does not currently define Composer script aliases for linting.

On Windows, run PHPCS directly after `composer install`:

```powershell
vendor\bin\phpcs.bat --standard=phpcs.xml --extensions=php --ignore=vendor,node_modules .
```

Verify that the executable is available with:

```powershell
vendor\bin\phpcs.bat --version
```

## What works without WordPress

The following activities are checkout-local after dependencies are installed:

- Editing and Git operations
- JavaScript and CSS builds
- JavaScript and CSS linting
- Formatting
- PHP syntax and coding-standard checks
- Plugin ZIP creation

PHP coding-standard checks do not execute WordPress functions. JavaScript builds can process WordPress package imports, but WordPress supplies the corresponding runtime dependencies when the built scripts are enqueued.

## What requires WordPress

Connect the checkout to a WordPress installation before testing:

- Hooks and WordPress PHP APIs
- Block registration and the block editor
- Admin pages and Data Views
- REST API behavior
- Database reads and writes
- Permissions, capabilities, and lifecycle timing
- Frontend rendering

Running a plugin PHP file directly does not bootstrap WordPress and can produce undefined-function errors.

## Worktrees

A branch is a line of Git history. A worktree is a folder where you can use that branch. Keep `main` open in the primary repository folder and open the feature worktree in a second VS Code window. The two folders share committed history and have separate working files, staging areas, and installed dependencies.

Publish every development branch to GitHub as soon as you create it. Commit and push at coherent checkpoints and before ending a development session so GitHub has the latest committed work. Uncommitted changes are not backed up by Git, even when the branch is synchronized.

The examples use PowerShell and a branch named `feature/my-change`. Replace the example branch name and folder paths with your own. Use `git status --short --branch` to confirm the current branch before running commands. If it shows `HEAD (no branch)`, stop and create or switch to the intended branch before committing any work. If a Git command reports an error, stop there and resolve it before continuing.

### Create a branch and worktree

1. Open the primary repository folder in VS Code. Confirm that `git status --short --branch` shows `main` with no changed files listed. If another branch is checked out and the working files are clean, run `git switch main`.
2. Update your view of GitHub and bring any new `origin/main` commits into local `main`. `origin/main` represents GitHub's `main` as of your last fetch. A fast-forward moves the branch pointer along existing history. If Git reports that the branches have diverged, resolve that before creating the worktree.

   ```powershell
   git fetch origin
   git merge --ff-only origin/main
   ```

3. Create the branch and check it out in a new folder. This example makes the feature folder a sibling of the primary repository folder. Pick a folder name that is available.

   ```powershell
   git worktree add -b feature/my-change ..\dynamic-table-blocks-my-change main
   git worktree list
   ```

   The list should show the primary folder on `[main]` and the new folder on `[feature/my-change]`. Keep the primary repository in its current location so Git can find the linked worktree.
4. In VS Code, open a new window and use **File > Open Folder** to open the feature worktree folder listed by Git. Confirm that the status bar shows `feature/my-change`. From this VS Code window, which is opened to the feature worktree rather than the primary worktree on `main`, publish the branch and set its upstream tracking branch.

   ```powershell
   git push --set-upstream origin feature/my-change
   git status --short --branch
   ```

   The status must begin with `## feature/my-change...origin/feature/my-change`, with no `ahead`, `behind`, or `HEAD (no branch)` indicator. Confirm that the branch appears on GitHub, then follow [Provision a checkout](#provision-a-checkout) in the new window.

### Switch the Local site's plugin junction

Use this procedure when an existing Windows junction connects the Local site to a checkout. The junction lives at `app\public\wp-content\plugins\dynamic-table-blocks` inside the Local site folder. Keep that path the same so WordPress continues to recognize the plugin.

1. Stop the site in Local and stop any `npm start` watcher for the checkout you are leaving.
2. Replace the three example paths below. When switching to the feature, the current checkout is `main` and the next checkout is the feature worktree. To switch back, swap the two checkout paths. The script checks the existing junction and the destination plugin file before replacing the link.

   ```powershell
   & {
       $ErrorActionPreference = 'Stop'
       $siteFolder = 'C:\path\to\Local Sites\my-site'
       $currentCheckout = 'C:\path\to\dynamic-table-blocks'
       $nextCheckout = 'C:\path\to\dynamic-table-blocks-my-change'

       $pluginLink = Join-Path $siteFolder 'app\public\wp-content\plugins\dynamic-table-blocks'
       $currentTarget = (Get-Item -LiteralPath $currentCheckout).FullName
       $nextTarget = (Get-Item -LiteralPath $nextCheckout).FullName
       $junction = Get-Item -LiteralPath $pluginLink

       if ($junction.LinkType -ne 'Junction' -or $junction.Target -notcontains $currentTarget) {
           throw 'The plugin path is not a junction to the expected checkout.'
       }
       if (-not (Test-Path -LiteralPath (Join-Path $nextTarget 'dynamic-table-blocks.php') -PathType Leaf)) {
           throw 'The destination checkout does not contain the plugin file.'
       }

       [System.IO.Directory]::Delete($pluginLink, $false)
       New-Item -ItemType Junction -Path $pluginLink -Value $nextTarget | Out-Null
       Get-Item -LiteralPath $pluginLink | Format-List LinkType, Target
   }
   ```

3. Confirm that the output shows `LinkType : Junction` and that `Target` is the checkout you want to test. Start the site in Local. If you need a build watcher, start it in the VS Code window for that checkout.

For simultaneous testing, give each Local site its own junction and point each one at a different checkout.

### Merge the feature back into `main`

In this procedure, the **feature worktree window** is the VS Code window opened to the feature worktree containing the branch to be merged. The **primary worktree window** is the VS Code window opened to the primary checkout on `main`.

1. **In the feature worktree window**, stop the build watcher and run `git status --short --branch`. Review the changes you intend to merge, including any generated build output. In VS Code's **Source Control** view, use **+** to stage the files you want in the commit, enter a message, and select **Commit**. Staging selects the files for the next commit. Uncommitted changes stay in the feature folder.
2. Run the relevant build, lint, and [runtime checks](#runtime-verification). Review any files changed by the build and commit the generated changes that belong with the feature. Push the completed feature branch to GitHub before merging it.

   ```powershell
   git push
   git status --short --branch
   ```

   The status should show `feature/my-change...origin/feature/my-change` with no `ahead` or `behind` count. Repeat the commit-and-push cycle at coherent checkpoints during longer work and before ending each development session.
3. **In the primary worktree window**, confirm that `git status --short --branch` shows `main` with no changed files listed. Run the following commands in order. If either fast-forward fails, check which branch has new commits and reconcile the histories before trying again.

   ```powershell
   git fetch origin
   git merge --ff-only origin/main
   git merge --ff-only feature/my-change
   git log -1 --oneline --decorate
   git rev-list --left-right --count main...feature/my-change
   git status --short --branch
   ```

   After the fast-forward, the log should show both branch names at the same commit and the comparison should print `0 0`. An `[ahead N]` status counts local commits waiting to be pushed to GitHub.

   Follow [Refresh a checkout after a merge](#refresh-a-checkout-after-a-merge) in the primary worktree window.
4. When ready to update GitHub, run `git push origin main` from the primary worktree window or use **Git: Push** there. After a successful push, `git status --short --branch` should show `## main...origin/main` with no ahead or behind count.
5. [Switch the site's junction](#switch-the-local-sites-plugin-junction) back to the primary checkout, verify its target, and run your final checks from `main`.

### Remove the worktree and branch

1. Confirm the site's junction points to the primary checkout. In the feature worktree window, check `git status --short --branch` and save any uncommitted or untracked files you want to keep. Removing the worktree also removes its local dependencies and other ignored files. Close the feature worktree window.
2. From the primary worktree window on `main`, run `git log --oneline main..feature/my-change`. Proceed when it prints nothing, which means the feature branch has no commits missing from `main`. Then remove the feature folder and delete its local branch.

   ```powershell
   git worktree remove ..\dynamic-table-blocks-my-change
   git branch -d feature/my-change
   git worktree list
   ```

   Use the same folder path you used to create the worktree. If Git refuses to remove it, reopen the feature folder and check for files you still need. The final worktree list should omit the feature folder.
3. After confirming that the merged `main` branch is on GitHub, delete the remote feature branch with `git push origin --delete feature/my-change`.

## Adding a React admin page

1. Register the WordPress menu or submenu in `DTBK_Admin::admin_menu()` with the appropriate capability. Pass the returned screen hook to `register_admin_app_assets()`.
2. In the menu callback, call `render_admin_app()` with the page ID and any initial public data. Keep the capability check on any REST endpoint the page uses.
3. Add the same page ID and its component to `src/admin/pages.js`. Use `AdminPage` for the layout and the top notice list. Read initial data from the `pageData` prop.
4. Rebuild and open both Main and the new screen in WordPress. Verify direct navigation, access with and without the required capability, and notice placement.

The shared admin bundle is generated at `build/admin/main/index.*`. Adding a route does not require another webpack entry.


## Runtime verification

After connecting a checkout to WordPress, verify at minimum:

1. WordPress recognizes the plugin at `dynamic-table-blocks/dynamic-table-blocks.php`.
2. The plugin remains activated.
3. The block editor loads without browser-console errors.
4. A table can be opened, changed, saved, and reloaded.
5. Frontend output renders correctly.
6. Relevant REST, admin, and database behavior works for the branch.

