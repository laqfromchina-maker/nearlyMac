# Windows installer artwork, using the product's wave icon at native resolution.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$icon = [Drawing.Icon]::new("$PSScriptRoot\..\assets\luma.ico", 256, 256)
$badge = $icon.ToBitmap()
$background = [Drawing.Bitmap]::new(656, 1256)
$g = [Drawing.Graphics]::FromImage($background)
$rect = [Drawing.Rectangle]::new(-2, -2, 660, 1260)
$g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.TextRenderingHint = [Drawing.Text.TextRenderingHint]::AntiAliasGridFit

function New-WaveGradient([string]$From,[string]$To,[single]$Degrees) {
    return [Drawing.Drawing2D.LinearGradientBrush]::new($rect,
        [Drawing.ColorTranslator]::FromHtml($From), [Drawing.ColorTranslator]::FromHtml($To), $Degrees)
}
function Add-WaveBand([int[]]$Points, [string]$From, [string]$To, [single]$Degrees) {
    $brush = New-WaveGradient $From $To $Degrees
    $path = [Drawing.Drawing2D.GraphicsPath]::new()
    $path.AddBezier(-2,$Points[0],$Points[1],$Points[2],$Points[3],$Points[4],658,$Points[5])
    $path.AddLine(658,1258,-2,1258)
    $path.CloseFigure()
    $g.FillPath($brush, $path)
    $brush.Dispose()
    $path.Dispose()
}
try {
    $badge.Save("$OutputDirectory\badge.png", [Drawing.Imaging.ImageFormat]::Png)
    $sky = New-WaveGradient '#ff7059' '#ffdf88' 28
    $g.FillRectangle($sky, $rect)
    $sky.Dispose()
    Add-WaveBand @(48,278,98,355,354,454) '#ff495d' '#ff91d8' 22
    Add-WaveBand @(216,212,303,531,553,692) '#3821b1' '#cd46e6' 12
    Add-WaveBand @(553,260,457,374,946,873) '#2042af' '#3de3ff' 67
    Add-WaveBand @(741,310,571,410,1086,991) '#101364' '#0d7ae5' 45
    Add-WaveBand @(917,210,812,413,1262,1107) '#160e55' '#2646a6' 25
    $g.DrawImage($badge,200,355,256,256)
    $type = [Drawing.Font]::new('Segoe UI Semibold',74,[Drawing.FontStyle]::Regular,[Drawing.GraphicsUnit]::Pixel)
    $alignment = [Drawing.StringFormat]::new()
    $alignment.Alignment = [Drawing.StringAlignment]::Center
    $g.DrawString('nearlyMac', $type, [Drawing.Brushes]::White, [Drawing.PointF]::new(328,628), $alignment)
    $alignment.Dispose()
    $type.Dispose()
    $background.Save("$OutputDirectory\wave.png", [Drawing.Imaging.ImageFormat]::Png)
} finally {
    $g.Dispose()
    $background.Dispose()
    $icon.Dispose()
    $badge.Dispose()
}
