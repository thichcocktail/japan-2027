param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('pull', 'push', 'status', 'build')]
    [string]$Action,

    [string]$RoomId = 'nha-minh-2027',
    [string]$DataFile = '',
    [switch]$UpdateDefaultJs,
    [switch]$Force
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$RepoRoot = Split-Path -Parent $PSScriptRoot
if (-not $DataFile) {
    $DataFile = Join-Path $RepoRoot 'data\trip-data.json'
}
$DefaultJsFile = Join-Path $RepoRoot 'js\default-data.js'
$BackupDir = Join-Path $RepoRoot '.backups'
$StateFile = Join-Path $BackupDir 'sync-state.json'

$ApiKey = 'AIzaSyBzN3Y4k7mtqKQuNnVLRjWpopZ4np7l-mE'
$ProjectId = 'nhatban2027-7c55d'
$ChunkCharSize = 450000

function Get-FirebaseAccessToken {
    $cfgPath = Join-Path $env:USERPROFILE '.config\configstore\firebase-tools.json'
    if (-not (Test-Path $cfgPath)) {
        throw 'Chua dang nhap Firebase CLI. Chay: npx.cmd -y firebase-tools@latest login'
    }
    $cfg = Get-Content $cfgPath -Raw | ConvertFrom-Json
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if (-not $cfg.tokens -or -not $cfg.tokens.access_token -or ($cfg.tokens.expires_at -and ([long]$cfg.tokens.expires_at -lt ($nowMs + 60000)))) {
        # Trigger silent token refresh via firebase-tools CLI
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        & npx.cmd -y firebase-tools@latest projects:list --non-interactive *> $null
        $ErrorActionPreference = $prevPref
        $cfg = Get-Content $cfgPath -Raw | ConvertFrom-Json
    }
    if (-not $cfg.tokens -or -not $cfg.tokens.access_token) {
        throw 'Khong lay duoc token Firebase CLI. Vui long chay lai: npx.cmd -y firebase-tools@latest login'
    }
    return $cfg.tokens.access_token
}

function Get-FirestoreDocUrl([string]$DocId) {
    return "https://firestore.googleapis.com/v1/projects/$ProjectId/databases/(default)/documents/artifacts/japan-trip-2027/public/data/trips/$DocId"
}

function Get-FirestoreDoc([string]$Token, [string]$DocId) {
    $url = Get-FirestoreDocUrl -DocId $DocId
    $headers = @{ Authorization = "Bearer $Token" }
    try {
        return Invoke-RestMethod -Method Get -Uri $url -Headers $headers
    } catch {
        $statusCode = $null
        if ($_.Exception.Response) {
            $statusCode = [int]$_.Exception.Response.StatusCode
        }
        if ($statusCode -eq 404) {
            return $null
        }
        throw
    }
}

function Get-FullRemotePayload([string]$Token, [string]$Room) {
    $rootDoc = Get-FirestoreDoc -Token $Token -DocId $Room
    if ($null -eq $rootDoc -or -not $rootDoc.fields.payload.stringValue) {
        return $null
    }
    $full = $rootDoc.fields.payload.stringValue
    $chunkCount = 1
    if ($rootDoc.fields.chunkCount -and $rootDoc.fields.chunkCount.integerValue) {
        $chunkCount = [int]$rootDoc.fields.chunkCount.integerValue
    }
    for ($i = 1; $i -lt $chunkCount; $i++) {
        $cDoc = Get-FirestoreDoc -Token $Token -DocId ("{0}__c{1}" -f $Room, $i)
        if ($null -eq $cDoc -or -not $cDoc.fields.chunk.stringValue) {
            throw "Missing Firestore overflow chunk ${Room}__c${i} (expected $chunkCount chunks)."
        }
        $full += $cDoc.fields.chunk.stringValue
    }
    return @{
        payload    = $full
        chunkCount = $chunkCount
        updatedAt  = $rootDoc.fields.updatedAt.integerValue
    }
}

function Test-TripDataSchema($Obj) {
    if ($null -eq $Obj) { throw 'Trip data payload is null.' }
    if (-not ($Obj.days -is [System.Collections.IEnumerable]) -or @($Obj.days).Count -eq 0) {
        throw 'Trip data validation failed: "days" must be a non-empty array.'
    }
    if ($null -eq $Obj.vault) {
        throw 'Trip data validation failed: "vault" array is missing.'
    }
    if ($null -eq $Obj.checklist) {
        throw 'Trip data validation failed: "checklist" array is missing.'
    }
}

function Count-JsonArray($Arr) {
    if ($null -eq $Arr) { return 0 }
    return @($Arr).Count
}

function Write-DefaultDataJs([string]$JsonText) {
    $jsDir = Split-Path -Parent $DefaultJsFile
    if (-not (Test-Path $jsDir)) {
        New-Item -ItemType Directory -Path $jsDir -Force | Out-Null
    }
    $content = "// Auto-synced from data/trip-data.json - DO NOT EDIT BY HAND`nwindow.DEFAULT_TRIP_DATA = $JsonText;`n"
    [System.IO.File]::WriteAllText($DefaultJsFile, $content, (New-Object System.Text.UTF8Encoding($false)))
}

function Save-Backup([string]$SourceJsonText, [string]$Tag) {
    if (-not (Test-Path $BackupDir)) {
        New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
    }
    $stamp = (Get-Date).ToString('yyyyMMdd-HHmmss')
    $backupPath = Join-Path $BackupDir "trip-data-$Tag-$stamp.json"
    [System.IO.File]::WriteAllText($backupPath, $SourceJsonText, (New-Object System.Text.UTF8Encoding($false)))
    return $backupPath
}

function Save-SyncState([string]$UpdatedAt) {
    if (-not (Test-Path $BackupDir)) {
        New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
    }
    $state = @{ room = $RoomId; lastSyncedUpdatedAt = "$UpdatedAt"; savedAt = (Get-Date).ToString('s') } | ConvertTo-Json
    [System.IO.File]::WriteAllText($StateFile, $state, (New-Object System.Text.UTF8Encoding($false)))
}

function ConvertFrom-LargeJson {
    param([Parameter(Mandatory = $true)][string]$JsonText)
    Add-Type -AssemblyName System.Web.Extensions
    $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $ser.MaxJsonLength = [int]::MaxValue
    $ser.RecursionLimit = 100
    return $ser.DeserializeObject($JsonText)
}

# 'build' = offline: only regenerate js/default-data.js from the local data file (for local demo preview)
if ($Action -eq 'build') {
    if (-not (Test-Path $DataFile)) { throw "Data file not found: $DataFile" }
    $localObj = ConvertFrom-LargeJson ([System.IO.File]::ReadAllText($DataFile, [System.Text.Encoding]::UTF8))
    Test-TripDataSchema -Obj $localObj
    Write-DefaultDataJs -JsonText ([System.IO.File]::ReadAllText($DataFile, [System.Text.Encoding]::UTF8))
    Write-Output "Built $DefaultJsFile from $DataFile (local only, nothing pushed)."
    exit 0
}

$token = Get-FirebaseAccessToken

if ($Action -eq 'status') {
    $remote = Get-FullRemotePayload -Token $token -Room $RoomId
    if ($null -eq $remote) {
        Write-Output "REMOTE ($RoomId): Not initialized yet."
    } else {
        $remoteObj = ConvertFrom-LargeJson $remote.payload
        $remoteActCount = 0
        foreach ($d in $remoteObj['days']) { $remoteActCount += (Count-JsonArray $d['activities']) }
        $byteLen = [System.Text.Encoding]::UTF8.GetByteCount($remote.payload)
        Write-Output ("REMOTE ({0}): days={1} | activities={2} | vault={3} | checklist={4} | chunks={5} | size={6}KB | updatedAt={7}" -f `
            $RoomId, (Count-JsonArray $remoteObj['days']), $remoteActCount, (Count-JsonArray $remoteObj['vault']), (Count-JsonArray $remoteObj['checklist']), $remote.chunkCount, [math]::Round($byteLen / 1024, 1), $remote.updatedAt)
    }

    if (Test-Path $DataFile) {
        $localRaw = [System.IO.File]::ReadAllText($DataFile, [System.Text.Encoding]::UTF8)
        $localObj = ConvertFrom-LargeJson $localRaw
        $localActCount = 0
        foreach ($d in $localObj['days']) { $localActCount += (Count-JsonArray $d['activities']) }
        Write-Output ("LOCAL  (file): days={0} | activities={1} | vault={2} | checklist={3}" -f `
            (Count-JsonArray $localObj['days']), $localActCount, (Count-JsonArray $localObj['vault']), (Count-JsonArray $localObj['checklist']))
    } else {
        Write-Output "LOCAL  (file): $DataFile does not exist yet."
    }
    exit 0
}

if ($Action -eq 'pull') {
    $remote = Get-FullRemotePayload -Token $token -Room $RoomId
    if ($null -eq $remote) {
        Write-Error "No trip payload found in Firebase room '$RoomId'."
        exit 1
    }

    $parsed = ConvertFrom-LargeJson $remote.payload
    Test-TripDataSchema -Obj $parsed

    if (Test-Path $DataFile) {
        $existingRaw = [System.IO.File]::ReadAllText($DataFile, [System.Text.Encoding]::UTF8)
        $bak = Save-Backup -SourceJsonText $existingRaw -Tag 'pre-pull'
        Write-Output "Backed up local data to: $bak"
    }

    $dataDir = Split-Path -Parent $DataFile
    if (-not (Test-Path $dataDir)) {
        New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
    }

    $prettyJson = $parsed | ConvertTo-Json -Depth 20
    [System.IO.File]::WriteAllText($DataFile, $prettyJson, (New-Object System.Text.UTF8Encoding($false)))
    Write-Output "Pulled live Firebase room '$RoomId' ($($remote.chunkCount) chunk(s)) -> $DataFile"
    $defaultDataPath = Join-Path $RepoRoot 'data\trip-data.json'
    if ((Resolve-Path $DataFile).Path -eq (Resolve-Path $defaultDataPath).Path) {
        Save-SyncState -UpdatedAt $remote.updatedAt
        Write-Output "Recorded sync base updatedAt=$($remote.updatedAt)"
    }

    if ($UpdateDefaultJs) {
        Write-DefaultDataJs -JsonText $prettyJson
        Write-Output "Updated $DefaultJsFile"
    }
    exit 0
}

if ($Action -eq 'push') {
    if (-not (Test-Path $DataFile)) {
        throw "Data file not found: $DataFile"
    }

    $localRaw = [System.IO.File]::ReadAllText($DataFile, [System.Text.Encoding]::UTF8)
    $localObj = ConvertFrom-LargeJson $localRaw
    Test-TripDataSchema -Obj $localObj

    $remote = Get-FullRemotePayload -Token $token -Room $RoomId
    if ($null -ne $remote -and $remote.payload) {
        # Safety guard: refuse to overwrite changes made on the phones since our last pull/push
        $baseUpdatedAt = $null
        if (Test-Path $StateFile) {
            $baseUpdatedAt = ([System.IO.File]::ReadAllText($StateFile, [System.Text.Encoding]::UTF8) | ConvertFrom-Json).lastSyncedUpdatedAt
        }
        if (-not $Force -and "$baseUpdatedAt" -ne "$($remote.updatedAt)") {
            $remoteCopy = Save-Backup -SourceJsonText $remote.payload -Tag "remote-$RoomId-changed"
            Write-Error ("ABORTED: Firebase room '$RoomId' changed since last sync (base=$baseUpdatedAt, remote=$($remote.updatedAt)). " +
                "Someone edited on a phone. Remote copy saved to $remoteCopy - merge it into $DataFile, then push with -Force.")
            exit 2
        }
        $bak = Save-Backup -SourceJsonText $remote.payload -Tag "remote-$RoomId-pre-push"
        Write-Output "Backed up previous remote state to: $bak"
    }

    $compactPayload = $localObj | ConvertTo-Json -Depth 20 -Compress
    $totalLen = $compactPayload.Length
    $chunks = New-Object System.Collections.Generic.List[string]
    for ($offset = 0; $offset -lt $totalLen; $offset += $ChunkCharSize) {
        $take = [Math]::Min($ChunkCharSize, $totalLen - $offset)
        $chunks.Add($compactPayload.Substring($offset, $take))
    }
    if ($chunks.Count -eq 0) { $chunks.Add('{}') }

    $nowMs = [int64]([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    $headers = @{ Authorization = "Bearer $token" }

    # 1. Write overflow chunks FIRST so onSnapshot readers on root doc never see missing chunks
    for ($i = 1; $i -lt $chunks.Count; $i++) {
        $chunkDocId = "{0}__c{1}" -f $RoomId, $i
        $chunkBody = @{
            fields = @{
                chunk      = @{ stringValue = $chunks[$i] }
                chunkIndex = @{ integerValue = "$i" }
                updatedAt  = @{ integerValue = "$nowMs" }
            }
        } | ConvertTo-Json -Depth 10 -Compress
        $chunkUrl = (Get-FirestoreDocUrl -DocId $chunkDocId) + '?updateMask.fieldPaths=chunk&updateMask.fieldPaths=chunkIndex&updateMask.fieldPaths=updatedAt'
        $chunkBytes = [System.Text.Encoding]::UTF8.GetBytes($chunkBody)
        Invoke-RestMethod -Method Patch -Uri $chunkUrl -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $chunkBytes | Out-Null
    }

    # 2. Write root document LAST (triggers onSnapshot atomically)
    $rootBody = @{
        fields = @{
            payload    = @{ stringValue = $chunks[0] }
            chunkCount = @{ integerValue = "$($chunks.Count)" }
            updatedAt  = @{ integerValue = "$nowMs" }
        }
    } | ConvertTo-Json -Depth 10 -Compress

    $rootUrl = (Get-FirestoreDocUrl -DocId $RoomId) + '?updateMask.fieldPaths=payload&updateMask.fieldPaths=chunkCount&updateMask.fieldPaths=updatedAt'
    $rootBytes = [System.Text.Encoding]::UTF8.GetBytes($rootBody)
    Invoke-RestMethod -Method Patch -Uri $rootUrl -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $rootBytes | Out-Null

    Write-Output "Pushed $DataFile -> live Firebase room '$RoomId' (chunks=$($chunks.Count), updatedAt=$nowMs)"
    Save-SyncState -UpdatedAt "$nowMs"

    if ($UpdateDefaultJs) {
        $prettyJson = $localObj | ConvertTo-Json -Depth 20
        Write-DefaultDataJs -JsonText $prettyJson
        Write-Output "Updated $DefaultJsFile"
    }
    exit 0
}
