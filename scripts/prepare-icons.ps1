$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$iconDir = Join-Path $root 'icon'
$srcPng = Join-Path $iconDir 'youcut-icon.png'
$srcIco = Join-Path $iconDir 'youcut-icon.ico'

if (-not (Test-Path $srcPng)) {
  throw "Source PNG not found: $srcPng"
}
if (-not (Test-Path $srcIco)) {
  throw "Source ICO not found: $srcIco"
}

$buildDir = Join-Path $root 'build'
$rendererAssetsDir = Join-Path $root 'src\renderer\src\assets'
$rendererPublicDir = Join-Path $root 'src\renderer\public'

New-Item -ItemType Directory -Force -Path $buildDir, $rendererAssetsDir, $rendererPublicDir | Out-Null

# Verify source PNG dimensions (must be square and >= 256px)
$orig = [System.Drawing.Image]::FromFile($srcPng)
try {
  if ($orig.Width -ne $orig.Height) {
    throw "Source icon is not square: $($orig.Width)x$($orig.Height)"
  }
  if ($orig.Width -lt 256) {
    throw "Source icon is too small: $($orig.Width)x$($orig.Height)"
  }

  # Copy exact original .ico (contains 16, 24, 32, 48, 64, 128, 256 px 32-bit ARGB frames)
  Copy-Item -Path $srcIco -Destination (Join-Path $buildDir 'icon.ico') -Force
  Copy-Item -Path $srcIco -Destination (Join-Path $rendererPublicDir 'favicon.ico') -Force

  # Generate clean high-quality PNG sizes in build/ without modifying originals
  $sizes = @(16, 24, 32, 48, 64, 128, 256, 512, 1024)
  foreach ($s in $sizes) {
    $bmp = New-Object System.Drawing.Bitmap($s, $s, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try {
      $g.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
      $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
      $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $g.Clear([System.Drawing.Color]::Transparent)
      $g.DrawImage($orig, 0, 0, $s, $s)
      $outPath = Join-Path $buildDir "icon-$s.png"
      $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
      $g.Dispose()
      $bmp.Dispose()
    }
  }

  # Copy crisp 256px PNG for renderer logo & favicon fallback (bundled offline by Vite)
  Copy-Item -Path (Join-Path $buildDir 'icon-256.png') -Destination (Join-Path $rendererAssetsDir 'youcut-icon.png') -Force
  Copy-Item -Path (Join-Path $buildDir 'icon-256.png') -Destination (Join-Path $rendererPublicDir 'icon.png') -Force
} finally {
  $orig.Dispose()
}

# Verify generated ICO frames
$icoBytes = [IO.File]::ReadAllBytes((Join-Path $buildDir 'icon.ico'))
$frameCount = [BitConverter]::ToUInt16($icoBytes, 4)
Write-Host "Prepared build/icon.ico ($frameCount frames) and PNG sizes 16..1024 px."
for ($i = 0; $i -lt $frameCount; $i++) {
  $off = 6 + $i * 16
  $w = $icoBytes[$off]; if ($w -eq 0) { $w = 256 }
  $h = $icoBytes[$off + 1]; if ($h -eq 0) { $h = 256 }
  Write-Host "  ICO frame $($i + 1): ${w}x${h}"
}
