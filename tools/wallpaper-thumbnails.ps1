#requires -Version 7.2
# Generate only the small previews. The 6K PNG originals remain byte-for-byte intact.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$dir = Join-Path $PSScriptRoot '..\assets\guangyu'
$thumbs = [IO.Directory]::CreateDirectory((Join-Path $dir 'thumbs'))
$codec = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object MimeType -eq 'image/jpeg'
$options = [Drawing.Imaging.EncoderParameters]::new(1)
$options.Param[0] = [Drawing.Imaging.EncoderParameter]::new([Drawing.Imaging.Encoder]::Quality, [long]90)
try {
    foreach ($n in 1..8) {
        $id = '{0:D2}' -f $n
        $image = [Drawing.Image]::FromFile((Join-Path $dir "$id.png"))
        try {
            if ($image.Width -ne 6016 -or $image.Height -ne 3384) { throw "Unexpected size for $id.png" }
            $small = [Drawing.Bitmap]::new(480, 270)
            try {
                $g = [Drawing.Graphics]::FromImage($small)
                try {
                    $g.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                    $g.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::HighQuality
                    $g.DrawImage($image, 0, 0, $small.Width, $small.Height)
                } finally { $g.Dispose() }
                $small.Save((Join-Path $thumbs.FullName "$id.jpg"), $codec, $options)
            } finally { $small.Dispose() }
        } finally { $image.Dispose() }
    }
} finally { $options.Dispose() }
