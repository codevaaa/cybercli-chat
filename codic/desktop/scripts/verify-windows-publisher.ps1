[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$File,
    [Parameter(Mandatory)][string]$Publisher,
    [Parameter(Mandatory)][string]$CertificateSha256
)

$ErrorActionPreference = 'Stop'
if ($CertificateSha256 -notmatch '^[a-fA-F0-9]{64}$' -or -not $Publisher.Trim()) {
    throw 'Provide the trusted publisher name and signing certificate SHA-256.'
}
$artifact = Get-Item -LiteralPath $File
if ($artifact.PSIsContainer -or $artifact.Extension -ne '.exe' -or ($artifact.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) {
    throw 'Select a regular executable file.'
}
$signature = Get-AuthenticodeSignature -LiteralPath $artifact.FullName
if ($signature.Status -ne 'Valid' -or $signature.SignatureType -ne 'Authenticode' -or -not $signature.SignerCertificate) {
    throw 'The executable has no valid Authenticode signature.'
}
$certificate = $signature.SignerCertificate
$label = $certificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false)
if ($label -cne $Publisher.Trim()) { throw 'Unexpected publisher name.' }
if ($certificate.GetCertHashString([System.Security.Cryptography.HashAlgorithmName]::SHA256) -ne $CertificateSha256) {
    throw 'Unexpected signing certificate.'
}
if (-not $signature.TimeStamperCertificate) { throw 'No trusted timestamp was found.' }
Write-Output "Verified publisher, certificate and timestamp for $($artifact.Name)"
