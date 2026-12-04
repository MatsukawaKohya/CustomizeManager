import { spawn } from "node:child_process";
import { join } from "node:path";

export const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const prefix = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$inputData = $env:CM_OPERATION_INPUT | ConvertFrom-Json
`;

export function powershellScript(action) {
    const scripts = {
        admin: String.raw`
$principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
@{ elevated = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) } | ConvertTo-Json -Compress`,
        process: String.raw`
$p = Get-CimInstance Win32_Process -Filter "ProcessId = $($inputData.pid)"
if ($null -eq $p) { 'null' } else {
    @{ pid = [int]$p.ProcessId; parentPid = [int]$p.ParentProcessId; executable = $p.ExecutablePath;
       commandLine = $p.CommandLine; created = $p.CreationDate.ToUniversalTime().ToString('o') } | ConvertTo-Json -Compress
}`,
        stopProcess: String.raw`
$p = Get-CimInstance Win32_Process -Filter "ProcessId = $($inputData.pid)"
if ($null -ne $p) {
    if ($p.CreationDate.ToUniversalTime().ToString('o') -ne $inputData.created -or
        $p.ExecutablePath -ne $inputData.executable -or
        $p.CommandLine -ne $inputData.commandLine) {
        throw 'プロセスの識別情報が変わっています。別のプロセスは停止しません。'
    }
    try { Stop-Process -Id ([int]$inputData.pid) -Force -ErrorAction Stop }
    catch { if ($_.CategoryInfo.Category -ne 'ObjectNotFound') { throw } }
}
'{}'`,
        task: String.raw`
Import-Module ScheduledTasks
$task = Get-ScheduledTask -TaskPath '\' | Where-Object { $_.TaskName -eq $inputData.taskName }
if ($null -eq $task) { 'null' } else {
    @{ state = [string]$task.State; execute = $task.Actions[0].Execute; arguments = $task.Actions[0].Arguments;
       userId = $task.Principal.UserId; actionCount = @($task.Actions).Count } | ConvertTo-Json -Compress
}`,
        configure: String.raw`
Import-Module ScheduledTasks
$runtime = Join-Path $inputData.home 'runtime'
$logs = Join-Path $inputData.home 'logs'
$app = Join-Path $inputData.home 'app'
$config = Join-Path $inputData.home 'config'
foreach ($path in @($app, $config)) {
    & icacls.exe $path /grant '*S-1-5-19:(OI)(CI)(RX)' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'サービスアカウントの参照権限設定に失敗しました。' }
}
foreach ($path in @($runtime, $logs)) {
    & icacls.exe $path /grant '*S-1-5-19:(OI)(CI)(M)' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'サービスアカウントのログ権限設定に失敗しました。' }
}
$cache = Join-Path $app '.next\cache'
New-Item -ItemType Directory -Path $cache -Force | Out-Null
& icacls.exe $cache /grant '*S-1-5-19:(OI)(CI)(M)' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'アプリのキャッシュ権限設定に失敗しました。' }
$envFile = Join-Path $config 'app.env'
$acl = Get-Acl -LiteralPath $envFile
if (@($acl.Access | Where-Object { $_.AccessControlType -eq 'Deny' }).Count -gt 0) {
    throw 'app.envに拒否のアクセス権があります。自動解除せず、管理者に確認してください。'
}
$acl.SetAccessRuleProtection($true, $false)
foreach ($rule in @($acl.Access)) { $acl.RemoveAccessRuleSpecific($rule) }
foreach ($sid in @('S-1-5-18', 'S-1-5-32-544')) {
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
        [Security.Principal.SecurityIdentifier]::new($sid), 'FullControl', 'Allow'))
}
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
    [Security.Principal.SecurityIdentifier]::new('S-1-5-19'), 'ReadAndExecute', 'Allow'))
Set-Acl -LiteralPath $envFile -AclObject $acl
$taskAction = New-ScheduledTaskAction -Execute $inputData.node -Argument $inputData.arguments -WorkingDirectory $inputData.home
$principal = New-ScheduledTaskPrincipal -UserId 'LOCALSERVICE' -LogonType ServiceAccount -RunLevel Limited
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskPath '\' -TaskName $inputData.taskName -Action $taskAction -Principal $principal -Trigger $trigger -Settings $settings -Force | Out-Null
'{}'`,
        start: String.raw`
Start-ScheduledTask -TaskPath '\' -TaskName $inputData.taskName
'{}'`,
        stop: String.raw`
Stop-ScheduledTask -TaskPath '\' -TaskName $inputData.taskName
'{}'`,
        removeTask: String.raw`
Unregister-ScheduledTask -TaskPath '\' -TaskName $inputData.taskName -Confirm:$false
'{}'`,
        iis: String.raw`
Import-Module WebAdministration
$site = $inputData.settings.iisSite
$root = Join-Path $inputData.home 'iis'
$appcmd = "$env:windir\System32\inetsrv\appcmd.exe"
& $appcmd add backup ("Before_CM_HTTP_{0}_{1}" -f (Get-Date -Format 'yyyyMMdd_HHmmss'), [Guid]::NewGuid().ToString('N').Substring(0, 8)) | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'IIS設定のバックアップに失敗しました。' }
$existing = Get-Website | Where-Object { $_.Name -eq $site }
if ($null -ne $existing -and [Environment]::ExpandEnvironmentVariables($existing.PhysicalPath) -ne $root) {
    throw '同名のIISサイトが別のフォルダーを使用しています。変更しません。'
}
if ($null -eq $existing -and (Test-Path "IIS:\AppPools\$site")) {
    throw '同名のアプリケーションプールが既にあります。確認してください。'
}
$bindings = @(Get-WebBinding | Where-Object {
    $_.protocol -eq 'http' -and $_.bindingInformation -eq $inputData.binding
})
if ($null -eq $existing -and $bindings.Count -gt 0) { throw 'HTTPのバインドが既に使用されています。' }
$webConfig = Join-Path $root 'web.config'
if (Test-Path -LiteralPath $webConfig) {
    Copy-Item -LiteralPath $webConfig -Destination (Join-Path $inputData.home ("backups\iis_{0}.config" -f [Guid]::NewGuid().ToString('N')))
}
[System.IO.File]::WriteAllText($webConfig, $inputData.xml, [System.Text.UTF8Encoding]::new($false))
if ($null -eq $existing) {
    New-WebAppPool -Name $site | Out-Null
    Set-ItemProperty "IIS:\AppPools\$site" -Name managedRuntimeVersion -Value ''
    New-Website -Name $site -PhysicalPath $root -ApplicationPool $site -IPAddress $inputData.settings.iisAddress -Port $inputData.settings.iisPort -HostHeader $inputData.settings.publicHost | Out-Null
} else {
    if (-not (Get-WebBinding -Name $site -Protocol http | Where-Object { $_.bindingInformation -eq $inputData.binding })) {
        New-WebBinding -Name $site -Protocol http -IPAddress $inputData.settings.iisAddress -Port $inputData.settings.iisPort -HostHeader $inputData.settings.publicHost
    }
}
& icacls.exe $root /grant ("IIS AppPool\{0}:(OI)(CI)(RX)" -f $site) | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'IISフォルダーの参照権限設定に失敗しました。' }
$psPath = 'MACHINE/WEBROOT/APPHOST'
Set-WebConfigurationProperty -PSPath $psPath -Filter 'system.webServer/proxy' -Name enabled -Value $true
Set-WebConfigurationProperty -PSPath $psPath -Filter 'system.webServer/proxy' -Name preserveHostHeader -Value $true
if (-not (Get-WebConfiguration -PSPath $psPath -Location $site -Filter "system.webServer/rewrite/allowedServerVariables/add[@name='HTTP_X_FORWARDED_PROTO']")) {
    Add-WebConfigurationProperty -PSPath $psPath -Location $site -Filter 'system.webServer/rewrite/allowedServerVariables' -Name '.' -Value @{name='HTTP_X_FORWARDED_PROTO'}
}
Set-WebConfigurationProperty -PSPath $psPath -Location $site -Filter 'system.webServer/security/authentication/anonymousAuthentication' -Name enabled -Value $true
Set-WebConfigurationProperty -PSPath $psPath -Location $site -Filter 'system.webServer/security/authentication/windowsAuthentication' -Name enabled -Value $false
Start-Website -Name $site
'{}'`
    };
    if (!Object.hasOwn(scripts, action)) throw new Error(`未対応のWindows操作です: ${action}`);
    return prefix + scripts[action];
}

export async function windowsOperation(action, input) {
    return new Promise((resolve, reject) => {
        const child = spawn(powershell, ["-NoProfile", "-NonInteractive", "-Command", powershellScript(action)], {
            windowsHide: true, env: { ...process.env, CM_OPERATION_INPUT: JSON.stringify(input) },
            stdio: ["ignore", "pipe", "pipe"]
        });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (chunk) => { stdout += chunk; });
        child.stderr.on("data", (chunk) => { stderr += chunk; });
        child.once("error", reject);
        child.once("close", (code) => {
            if (code !== 0) return reject(new Error(`Windows操作 ${action} に失敗しました。\n${stderr.trim()}`));
            try { resolve(JSON.parse(stdout.replace(/^\uFEFF/, "").trim())); }
            catch (error) { reject(new Error(`Windows操作 ${action} の応答が不正です。`, { cause: error })); }
        });
    });
}

export function processInfo(pid) { return windowsOperation("process", { pid }); }
export function stopProcess(identity) { return windowsOperation("stopProcess", identity); }

export async function elevate(script, args) {
    const code = prefix + String.raw`
$arguments = @($inputData.arguments | ForEach-Object { '"' + $_ + '"' }) -join ' '
$child = Start-Process -FilePath $inputData.node -ArgumentList $arguments -Verb RunAs -Wait -PassThru
@{ code = $child.ExitCode } | ConvertTo-Json -Compress
`;
    return new Promise((resolve, reject) => {
        const child = spawn(powershell, ["-NoProfile", "-Command", code], {
            env: { ...process.env, CM_OPERATION_INPUT: JSON.stringify({ node: process.execPath, arguments: [script, ...args] }) },
            stdio: ["ignore", "pipe", "pipe"]
        });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (chunk) => { stdout += chunk; });
        child.stderr.on("data", (chunk) => { stderr += chunk; });
        child.once("error", reject);
        child.once("close", (code) => {
            if (code !== 0) return reject(new Error(`管理者としての実行が承認されなかったか、起動に失敗しました。\n${stderr.trim()}`));
            try { resolve(JSON.parse(stdout.trim()).code); } catch (error) { reject(error); }
        });
    });
}
