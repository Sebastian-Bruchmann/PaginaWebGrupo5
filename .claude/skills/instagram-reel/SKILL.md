---
name: instagram-reel
description: Ver un reel o post de Instagram a partir de su link: baja el texto de la publicación y el audio, y lo transcribe con Whisper en local. Usar cuando el usuario pase links de instagram.com/reel/ o instagram.com/p/ y haya que saber qué se dice o qué dice la publicación (por ejemplo, para armar un perfil de voz o analizar contenido).
---

# Ver reels de Instagram

Funciona con reels **públicos**. Hace falta red hacia: `www.instagram.com`, `i.instagram.com`, los CDN de video `scontent-*.cdninstagram.com` y, para bajar el modelo de Whisper la primera vez, `huggingface.co` y `us.aws.cdn.hf.co`.

## Pasos

1. Instalar las herramientas si faltan (ffmpeg ya viene en el entorno):
   ```bash
   pip install -q yt-dlp faster-whisper
   ```
2. Bajar el audio y la metadata a una carpeta del scratchpad:
   ```bash
   yt-dlp -x --audio-format mp3 --write-info-json -o "%(id)s.%(ext)s" "<URL>"
   ```
   - El texto de la publicación está en el campo `description` del `.info.json`.
   - Si sale "Instagram sent an empty media response", reintentar una vez después de unos segundos.
   - Si da un 403 del proxy, el CDN cambió de región: buscar el host en `formats[].url` del `.info.json` y pedir que se agregue a la red del entorno.
3. Transcribir con el script de esta carpeta:
   ```bash
   HF_HUB_DISABLE_XET=1 python3 -I .claude/skills/instagram-reel/transcribe.py <carpeta>/*.mp3
   ```
   Deja un `.txt` con marcas de tiempo al lado de cada mp3. Usa el modelo `small` en español y decodifica el audio con ffmpeg (evita una incompatibilidad de PyAV).

## Al leer la transcripción
Whisper se equivoca con nombres propios y palabras en inglés. Por ejemplo, transcribió "Geo" como "Xeo" y "reel" como "ril". Hay que corregirlas usando el texto de la publicación como referencia y no citar frases que hayan salido confusas.
