// Plays the game's Bink 2 skill videos for the Linux version. Runs under Wine/Proton, loads the
// game's own bink2w64.dll and writes decoded frames and sound to stdout; it does what
// src/main/skills/videoWorker.ts does in-process on Windows. Nothing is copied from the game.
//   binkpipe.exe <bink2w64.dll> <videos folder>
// stdin, one per line:  play <id> <file> | pause 0|1 | drawn | stop      (end of input: quit)
// stdout, little endian: u32 type, u32 id, u32 a, u32 b, f32 ahead, u32 length, then the bytes
//   type 1 frame (a width, b height, RGBA)  2 sound (a rate, b channels, 16 bit)  3 error text  4 ready
#include <windows.h>
#include <fcntl.h>
#include <io.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define RGBA 6
#define MAX_WIDTH 1000

typedef struct { uint32_t type, id, a, b; float ahead; uint32_t len; } Head;

static void *(*Open)(const char *, uint32_t);
static const char *(*GetError)(void);
static int32_t (*DoFrame)(void *);
static int32_t (*Copy)(void *, void *, int32_t, uint32_t, uint32_t, uint32_t, uint32_t);
static void (*Next)(void *);
static int32_t (*Wait)(void *);
static void (*Close)(void *);
static int32_t (*Pause)(void *, int32_t);
static void *(*OpenTrack)(void *, uint32_t);
static void (*CloseTrack)(void *);
static uint32_t (*TrackSize)(void *, uint32_t);
static uint32_t (*TrackData)(void *, void *, uint32_t); // the last one is the room in the buffer: without it, noise or a crash

static CRITICAL_SECTION lock;
static char queue[256][512];
static unsigned head, tail;
static volatile LONG ended;

static DWORD WINAPI reader(void *arg) {
  char line[512];
  (void)arg;
  while (fgets(line, sizeof line, stdin)) {
    line[strcspn(line, "\r\n")] = 0;
    for (;;) {
      EnterCriticalSection(&lock);
      int full = tail - head >= 256;
      if (!full) strcpy(queue[tail++ % 256], line);
      LeaveCriticalSection(&lock);
      if (!full) break;
      Sleep(1);
    }
  }
  InterlockedExchange(&ended, 1);
  return 0;
}

static int take(char *out) {
  EnterCriticalSection(&lock);
  int any = head != tail;
  if (any) strcpy(out, queue[head++ % 256]);
  LeaveCriticalSection(&lock);
  return any;
}

static void say(uint32_t type, uint32_t id, uint32_t a, uint32_t b, float ahead, const void *data, uint32_t len) {
  Head h = { type, id, a, b, ahead, len };
  if (fwrite(&h, sizeof h, 1, stdout) != 1 || (len && fwrite(data, 1, len, stdout) != len) || fflush(stdout)) ExitProcess(0);
}
static void fail(uint32_t id, const char *text) { say(3, id, 0, 0, 0, text, (uint32_t)strlen(text)); }

static void *bink, *track;
static uint8_t *pixels, *samples;
static uint32_t id, width, height, rate, channels, room;
static double fps, sent;
static int paused, waiting;

static void stop(void) {
  if (track) CloseTrack(track);
  if (bink) Close(bink);
  free(pixels);
  free(samples);
  bink = track = NULL;
  pixels = samples = NULL;
  waiting = 0;
}

static void play(uint32_t want, const char *folder, const char *file) {
  char path[2048];
  stop();
  id = want;
  paused = 0;
  if (strpbrk(file, "/\\:")) { fail(id, "Not a skill video"); return; }
  snprintf(path, sizeof path, "%s\\%s", folder, file);
  bink = Open(path, 0);
  if (!bink) {
    char text[512];
    const char *why = GetError();
    snprintf(text, sizeof text, "The video could not be opened: %s", why && *why ? why : "unknown format");
    fail(id, text);
    return;
  }
  const uint32_t *h = bink;
  width = h[0];
  height = h[1];
  fps = h[6] ? (double)h[5] / h[6] : 30;
  pixels = malloc((size_t)width * height * 4);
  track = OpenTrack(bink, 0);
  if (track) {
    const uint32_t *t = track;
    rate = t[0];
    channels = t[1];
    room = TrackSize(bink, 0);
    samples = malloc(room);
  }
  if (!pixels || (track && !samples)) { stop(); fail(id, "Out of memory"); }
}

// Half the size, each point the average of two of its four.
static void halve(void) {
  const uint32_t *in = (uint32_t *)pixels;
  uint32_t *out = (uint32_t *)pixels;
  uint32_t W = width >> 1, H = height >> 1;
  for (uint32_t y = 0; y < H; y++) {
    const uint32_t *p = in + (size_t)y * 2 * width;
    for (uint32_t x = 0; x < W; x++, p += 2) *out++ = ((p[0] >> 1) & 0x7f7f7f7f) + ((p[width + 1] >> 1) & 0x7f7f7f7f);
  }
}

static void step(void) {
  double now = (((uint32_t *)bink)[3] - 1) / fps;
  DoFrame(bink);
  if (track) {
    if (now == 0) sent = 0;
    uint32_t n = TrackData(track, samples, room);
    if (n) {
      say(2, id, rate, channels, (float)(sent - now), samples, n);
      sent += (double)n / 2 / channels / rate;
    }
  }
  Copy(bink, pixels, (int32_t)width * 4, height, 0, 0, RGBA);
  Next(bink);
  uint32_t w = width, h = height;
  if (w > MAX_WIDTH) { halve(); w >>= 1; h >>= 1; }
  waiting++;
  say(1, id, w, h, 0, pixels, w * h * 4);
}

int main(int argc, char **argv) {
  char line[512];
  _setmode(_fileno(stdout), _O_BINARY);
  setvbuf(stdout, NULL, _IOFBF, 1 << 20);
  if (argc < 3) return 2;
  HMODULE dll = LoadLibraryA(argv[1]);
  if (!dll) { fail(0, "The game's video player (bink2w64.dll) could not be loaded"); return 1; }
#define GET(var, name) if (!(var = (void *)GetProcAddress(dll, name))) { fail(0, "The game's video player has changed: no " name); return 1; }
  GET(Open, "BinkOpen") GET(GetError, "BinkGetError") GET(DoFrame, "BinkDoFrame") GET(Copy, "BinkCopyToBuffer")
  GET(Next, "BinkNextFrame") GET(Wait, "BinkWait") GET(Close, "BinkClose") GET(Pause, "BinkPause")
  GET(OpenTrack, "BinkOpenTrack") GET(CloseTrack, "BinkCloseTrack") GET(TrackSize, "BinkGetTrackMaxSize") GET(TrackData, "BinkGetTrackData")
  InitializeCriticalSection(&lock);
  timeBeginPeriod(1);
  CreateThread(NULL, 0, reader, NULL, 0, NULL);
  say(4, 0, 0, 0, 0, NULL, 0);
  while (!ended) {
    while (take(line)) {
      if (!strncmp(line, "play ", 5)) {
        char *file;
        uint32_t want = strtoul(line + 5, &file, 10);
        play(want, argv[2], *file == ' ' ? file + 1 : file);
      } else if (!strncmp(line, "pause ", 6)) {
        paused = line[6] == '1';
        if (bink) Pause(bink, paused);
      } else if (!strcmp(line, "drawn")) {
        if (waiting) waiting--;
      } else if (!strcmp(line, "stop")) stop();
    }
    if (bink && !paused && waiting < 3 && !Wait(bink)) step();
    else Sleep(bink && !paused ? 1 : 10);
  }
  stop();
  return 0;
}
