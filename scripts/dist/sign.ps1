param([switch]$Initialize)
$ErrorActionPreference = 'Stop'
$name = 'InkLeaf.Update.v1'
if ($Initialize) {
  if ([Security.Cryptography.CngKey]::Exists($name)) { throw 'Key already exists' }
  $key = [Security.Cryptography.CngKey]::Create([Security.Cryptography.CngAlgorithm]::ECDsaP256, $name)
} else {
  $key = [Security.Cryptography.CngKey]::Open($name)
}
$ecdsa = [Security.Cryptography.ECDsaCng]::new($key)
try {
  if ($Initialize) {
    $blob = $key.Export([Security.Cryptography.CngKeyBlobFormat]::EccPublicBlob)
    [Convert]::ToBase64String($blob[8..71])
  } else {
    $hash = [Convert]::FromBase64String([Console]::ReadLine())
    if ($hash.Length -ne 32) { throw 'Expected SHA-256' }
    [Convert]::ToBase64String($ecdsa.SignHash($hash))
  }
} finally {
  $ecdsa.Dispose()
  $key.Dispose()
}
