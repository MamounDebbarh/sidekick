# GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
# Writes quiet test speech as 16 kHz wav. Usage: say.ps1 voice out.wav volume text
param($voice, $out, [int]$volume, $text)
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoice($voice); $s.Volume = $volume
$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, 'Sixteen', 'Mono')
$s.SetOutputToWaveFile($out, $f); $s.Speak($text); $s.Dispose()
