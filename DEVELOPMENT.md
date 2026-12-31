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

Git brings in committed changes to dependency manifests, lockfiles, and `.nvmrc`. Each checkout uses the Node version active in its shell and its own installed dependencies. Use the same checks after switching branches in a reused worktree.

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

## Automated regression tests

Run the [collection regression suite](tests/README.md) for local database and controller checks and for HTTP checks against an authorized WordPress test environment.

The [test runner guide](tests/README.md) covers named tests, selected suites, the full Local regression, and release acceptance.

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

Use the existing `development` worktree for successive branches. Create a separate worktree when you need to keep another branch checked out at the same time, or when setting up `development` for the first time.

Publish every development branch to GitHub as soon as you create it. Commit and push at coherent checkpoints and before ending a development session so GitHub has the latest committed work. Uncommitted changes are not backed up by Git, even when the branch is synchronized.

The examples use PowerShell. Replace `[git branch name]`, including the brackets, with the full branch name, such as `fix/empty-saved-table-collection`. Replace example folder paths with your own. Use `git status --short --branch` to confirm the current branch before running commands. If it shows `HEAD (no branch)`, stop and create or switch to the intended branch before committing any work. If a Git command reports an error, stop there and resolve it before continuing.

### Start a development branch

1. Open the primary repository folder in VS Code. Confirm that `git status --short --branch` shows `main` with no changed files listed. If another branch is checked out and the working files are clean, run `git switch main`.
2. Update your view of GitHub and bring any new `origin/main` commits into local `main`. `origin/main` represents GitHub's `main` as of your last fetch. A fast-forward moves the branch pointer along existing history. If Git reports that the branches have diverged, resolve that before starting the new branch.

   ```powershell
   git fetch origin
   git merge --ff-only origin/main
   ```

3. Choose where to check out the new branch.

   - **Reuse `development`.** In the `development` worktree window, stop the build watcher and confirm that `git status --short --branch` lists no changed or untracked files. Run the following commands there. Git uses the updated local `main` as the starting point and leaves `main` checked out in the primary worktree.

     ```powershell
     git switch -c [git branch name] main
     git worktree list
     ```

   - **Create a new worktree.** From the primary worktree, choose an unused folder path. This example creates a sibling folder for a separate feature worktree. For a first-time `development` checkout, use the path where you plan to keep it.

     ```powershell
     git worktree add -b [git branch name] ..\dynamic-table-blocks-feature main
     git worktree list
     ```

     In VS Code, open a new window and use **File > Open Folder** to open the new worktree. Keep the primary repository in its current location so Git can find the linked worktree.

4. Confirm that `git worktree list` shows the primary folder on `[main]` and your chosen worktree on the new branch. In the feature worktree window, confirm that the VS Code status bar shows the new branch name. Publish the branch and set its upstream tracking branch from that window.

   ```powershell
   git push --set-upstream origin [git branch name]
   git status --short --branch
   ```

   The status must begin with `## [git branch name]...origin/[git branch name]`, with no `ahead`, `behind`, or `HEAD (no branch)` indicator. Confirm that the branch appears on GitHub. For a new worktree, follow [Provision a checkout](#provision-a-checkout). For a reused worktree, follow [Refresh a checkout after a merge](#refresh-a-checkout-after-a-merge) to check its existing dependencies and build the plugin for the new branch.

### Switch the Local site's plugin junction

Use this procedure when an existing Windows junction connects the Local site to a checkout. The junction lives at `app\public\wp-content\plugins\dynamic-table-blocks` inside the Local site folder. Keep that path the same so WordPress continues to recognize the plugin.

1. Stop the site in Local and stop any `npm start` watcher for the checkout you are leaving.
2. Replace the three example paths below. When switching to the feature, the current checkout is `main` and the next checkout is the feature worktree. To switch back, swap the two checkout paths. The script checks the existing junction and the destination plugin file before replacing the link.

   ```powershell
   & {
       $ErrorActionPreference = 'Stop'
       $siteFolder = 'C:\path\to\Local Sites\my-site'
       $currentCheckout = 'C:\path\to\dynamic-table-blocks'
       $nextCheckout = 'C:\path\to\dynamic-table-blocks-feature'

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

   The status should show `[git branch name]...origin/[git branch name]` with no `ahead` or `behind` count. Repeat the commit-and-push cycle at coherent checkpoints during longer work and before ending each development session.
3. **In the primary worktree window**, confirm that `git status --short --branch` shows `main` with no changed files listed. Run the following commands in order. If either fast-forward fails, check which branch has new commits and reconcile the histories before trying again.

   ```powershell
   git fetch origin
   git merge --ff-only origin/main
   git merge --ff-only [git branch name]
   git log -1 --oneline --decorate
   git rev-list --left-right --count main...[git branch name]
   git status --short --branch
   ```

   After the fast-forward, the log should show both branch names at the same commit and the comparison should print `0 0`. An `[ahead N]` status counts local commits waiting to be pushed to GitHub.

   Follow [Refresh a checkout after a merge](#refresh-a-checkout-after-a-merge) in the primary worktree window.
4. When ready to update GitHub, run `git push origin main` from the primary worktree window or use **Git: Push** there. After a successful push, `git status --short --branch` should show `## main...origin/main` with no ahead or behind count.
5. [Switch the site's junction](#switch-the-local-sites-plugin-junction) back to the primary checkout, verify its target, and run your final checks from `main`.

### Delete a merged feature branch

1. Run `git worktree list` to see where the finished branch is checked out. In `development`, switch to the next branch using [Start a development branch](#start-a-development-branch). If you want to delete the finished branch before starting another, stop the build watcher, confirm the worktree is clean, and run `git switch --detach main` inside `development`. Before resuming work, use the branch creation instructions to leave detached HEAD. If the branch is checked out in a disposable worktree, switch that worktree to another branch or [remove the worktree](#remove-a-disposable-worktree).
2. From the primary worktree on `main`, run `git worktree list` again and confirm the finished branch is no longer checked out anywhere. Run `git log --oneline main..[git branch name]`. Proceed only if the command succeeds and prints nothing.

   ```powershell
   git branch -d [git branch name]
   ```

3. To delete the remote feature branch as well, run `git fetch origin` and then `git log --oneline origin/main..origin/[git branch name]`. Proceed only if the comparison succeeds and prints nothing, which confirms GitHub's `main` contains the commits on the remote feature branch.

   ```powershell
   git push origin --delete [git branch name]
   ```

### Remove a disposable worktree

Use this procedure when you are done with a separate checkout. Keep `development` for the next branch. Removing a worktree removes its folder, including its installed dependencies and ignored files. Branch deletion is handled separately in [Delete a merged feature branch](#delete-a-merged-feature-branch).

1. Confirm that any Local site linked to the worktree has been [switched to a checkout you will keep](#switch-the-local-sites-plugin-junction). Stop the worktree's build watcher, check `git status --short --branch`, and save any uncommitted, untracked, or ignored files you want to keep outside that folder. Close the worktree's VS Code window.
2. From the primary worktree, run the following with the path of the disposable worktree as shown by `git worktree list`.

   ```powershell
   git worktree remove ..\dynamic-table-blocks-feature
   git worktree list
   ```

   If Git refuses to remove it, check the folder for changes or files you still need. The final worktree list should omit only the disposable folder you removed.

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

