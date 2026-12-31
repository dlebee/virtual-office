// The world clock: digital clocks on a post. A plugin draws itself; the office only says where it stands, and what time it is.
// BOARDS.md has the words that draw. Built with `make clock` in the folder above client.
#define EXPORT(name) __attribute__((export_name(name)))
#define IRON "#243b36"
#define BRASS "#c99a3c"

enum { ROOM = 4096, MOST = 12, ROW = 2, W = 2100, H = 1000, WIDE = 2230, HIGH = 1180, FOOT = 1500 }; // sizes in thousandths
enum { OUT = 60000 };
// The memory after what the compiler uses. Static arrays would need a start function, which the office does not allow.
extern char __heap_base[];
#define in (__heap_base)
#define out (__heap_base + ROOM + 1)

static int at = 1; // not 0, for the same reason

static void say(const char *s) { while (*s && at < OUT - 9) out[at++] = *s++; }
static void digits(int n) {
  char d[12]; int i = 0;
  do d[i++] = '0' + n % 10; while (n /= 10);
  while (i && at < OUT - 9) out[at++] = d[--i];
}
// A number in thousandths, after a space.
static void num(int n) {
  say(n < 0 ? " -" : " ");
  if (n < 0) n = -n;
  digits(n / 1000);
  say(".");
  n %= 1000;
  if (at >= OUT - 9) return;
  out[at++] = '0' + n / 100; out[at++] = '0' + n / 10 % 10; out[at++] = '0' + n % 10;
}
static void shape(const char *what, int count, const int *values, const char *color) {
  say(what);
  for (int i = 0; i < count; i++) num(values[i]);
  say(" "); say(color);
}
#define SHAPE(what, color, ...) do { const int v[] = {__VA_ARGS__}; shape(what, sizeof v / sizeof *v, v, color); say("\n"); } while (0)
#define TEXT(what, color, words, ...) do { const int v[] = {__VA_ARGS__}; shape(what, sizeof v / sizeof *v, v, color); say(" "); say(words); say("\n"); } while (0)

// Cuts the next word off, up to a tab or the end of the line.
static char *word(char **from) {
  char *start = *from, *s = start;
  while (*s && *s != '\t' && *s != '\n') s++;
  if (*s == '\t') *s++ = 0;
  *from = s;
  return start;
}
static int whole(const char *s) {
  int minus = *s == '-', n = 0;
  for (s += minus; *s >= '0' && *s <= '9'; s++) n = n * 10 + *s - '0';
  return minus ? -n : n;
}

// "clock, name, minute of the day, date, 1 if it is the time here"
typedef struct { char *name, *day; int minute, local; } Clock;

static void draw_clock(const Clock *c, int x, int y) {
  const int night = c->minute < 6 * 60 || c->minute >= 19 * 60; // the numbers are blue then
  SHAPE("box", BRASS, x, y, -20, W + 50, H + 50, 120);
  SHAPE("box", IRON, x, y, 0, W, H, 140);
  SHAPE("plate", "#0c1614", x, y - 30, 75, W - 120, 520, 60);
  TEXT("text", "#f2d58f", c->name, x - W / 2 + 80, y + H / 2 - 125, 80, 185, 0, W - 160);
  char time[9]; int i = 0, hour = c->minute / 60 % 12, min = c->minute % 60;
  if (!hour) hour = 12;
  if (hour > 9) time[i++] = '1';
  time[i++] = '0' + hour % 10; time[i++] = ':'; time[i++] = '0' + min / 10; time[i++] = '0' + min % 10;
  time[i++] = ' '; time[i++] = c->minute < 720 ? 'A' : 'P'; time[i++] = 'M'; time[i] = 0;
  TEXT("digits", night ? "#8fb8ff" : "#7df0b2", time, x, y - 30, 80, 420, 1000, W - 200);
  TEXT("text", c->local ? "#f2d58f" : "#c9d8d2", c->day, x - W / 2 + 80, y - H / 2 + 100, 80, 120, 0, W - 160);
}

// Where the office puts what it says to us.
EXPORT("place") char *place(int size) { return size > ROOM ? 0 : in; }

EXPORT("draw") char *draw(int size) {
  Clock clocks[MOST]; int count = 0;
  in[size] = 0; at = 0;
  for (char *s = in; *s && count < MOST;) {
    char *what = word(&s);
    if (what[0] == 'c' && what[1] == 'l') {
      Clock *c = &clocks[count++];
      c->name = word(&s); c->minute = whole(word(&s)); c->day = word(&s); c->local = whole(word(&s));
    }
    while (*s && *s != '\n') s++;
    if (*s) *s++ = 0;
  }
  const int rows = count ? (count + ROW - 1) / ROW : 1, top = FOOT + rows * HIGH;
  // The foot stays, and what is above it looks at whoever is there.
  SHAPE("cylinder", IRON, 0, 130, 0, 400, 260, 0);
  SHAPE("cylinder", BRASS, 0, 280, 0, 250, 60, 0);
  SHAPE("cylinder", IRON, 0, FOOT / 2, 0, 80, FOOT, 0);
  SHAPE("sphere", BRASS, 0, FOOT, 0, 130);
  say("face"); num(FOOT); say("\n");
  SHAPE("cylinder", IRON, 0, (FOOT + top) / 2 + 80, -150, 70, top - FOOT + 160, 0);
  SHAPE("sphere", BRASS, 0, top + 240, -150, 140);
  for (int row = 0; row < rows; row++) {
    const int left = count - row * ROW, here = left > ROW ? ROW : left > 0 ? left : 1, y = top - row * HIGH;
    SHAPE("cylinder", IRON, 0, y, -80, 50, here * WIDE, 1000);
    SHAPE("sphere", BRASS, -here * WIDE / 2, y, -80, 95);
    SHAPE("sphere", BRASS, here * WIDE / 2, y, -80, 95);
    for (int i = 0; i < here && i < left; i++) draw_clock(&clocks[row * ROW + i], (2 * i - here + 1) * WIDE / 2, y - 110 - H / 2);
  }
  out[at] = 0;
  return out;
}
