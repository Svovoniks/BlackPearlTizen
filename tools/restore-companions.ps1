#Requires -Version 7.0
# For a fresh copy of the TV source archive. Existing worktrees are left alone.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$projects = @(
    @{ Dir = 'desktop'; Repo = 'BlackPearl'; Base = '855727987e4d7dd47d7f1c900207a471959c7cb6'; Branch = 'tizen-host' },
    @{ Dir = 'mobile'; Repo = 'BlackPearlMobile'; Base = '22eb93777ae488e0eb6b5c7b9eeaf0328c2aee94'; Branch = 'tv-remote' }
)
function Invoke-CompanionGit {
    & git @args
    if ($LASTEXITCODE) { throw "Git failed with exit code $LASTEXITCODE" }
}
foreach ($project in $projects) {
    $name = $project.Dir
    $checkout = Join-Path $root "companions/$name"
    $bare = Join-Path $root ".tools/$name.git"
    $patch = Join-Path $root "patches/$name.patch"
    if (Test-Path -LiteralPath $checkout) {
        Write-Output "Keeping existing $name checkout."
        continue
    }
    if (-not (Test-Path -LiteralPath $bare)) {
        Invoke-CompanionGit init --bare $bare
        Invoke-CompanionGit -C $bare remote add origin ("https://github.com/Svovoniks/" + $project.Repo + ".git")
    }
    Invoke-CompanionGit -C $bare fetch --no-recurse-submodules --depth=1 origin $project.Base
    Invoke-CompanionGit -C $bare worktree add -b $project.Branch $checkout $project.Base
    Invoke-CompanionGit -C $checkout apply --check $patch
    Invoke-CompanionGit -C $checkout apply $patch
    Write-Output "Applied TV changes to $name on its own local branch."
}
