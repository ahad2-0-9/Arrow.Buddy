// Arrow Buddy's ears: Windows' own built-in speech recognizer (System.Speech, offline, ships with Windows).
// Listens for one sentence on the default microphone (or a .wav file given as the first argument, for tests)
// and prints JSON lines: ready, level (0-100), partial, final, none, error. Exits after one sentence,
// or when "stop" arrives on stdin.
using System;
using System.Globalization;
using System.Collections.Generic;
using System.Linq;
using System.Speech.Recognition;
using System.Speech.Synthesis;
using System.Speech.AudioFormat;
using System.Threading;
using System.Runtime.InteropServices;
using System.IO;
using System.Net;

class Ears {
    static readonly object Gate = new object();
    internal static void Say(string type, string key = null, string val = null) {
        string extra = "";
        if (key != null) {
            string v = val.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", " ").Replace("\n", " ");
            extra = key == "v" ? ",\"v\":" + val : ",\"" + key + "\":\"" + v + "\"";
        }
        lock (Gate) { Console.Out.WriteLine("{\"t\":\"" + type + "\"" + extra + "}"); Console.Out.Flush(); }
    }

    static int Main(string[] args) {
        Console.OutputEncoding = System.Text.Encoding.UTF8;
        if (args.Length >= 2 && args[0] == "--whisper") return Whisper.Run(args[1]);
        if (args.Length >= 2 && args[0] == "--stream") return Dictation.Run(args[1], null);
        if (args.Length >= 3 && args[0] == "--stream-file") return Dictation.Run(args[1], args[2]);
        if (args.Length >= 2 && args[0] == "--wake") return Wake.Run(args[1], null);
        if (args.Length >= 3 && args[0] == "--wake-file") return Wake.Run(args[1], args[2]);
        if (args.Length >= 2 && args[0] == "--say") return Voice.Speak(args);
        if (args.Length >= 1 && args[0] == "--voices") return Voice.List();
        if (args.Length >= 2 && args[0] == "--speakers") return Speakers.Cli(args[1]);
        try {
            var info = SpeechRecognitionEngine.InstalledRecognizers().FirstOrDefault(r => r.Culture.Name.StartsWith("en"));
            if (info == null) { Say("error", "text", "No English speech recognizer is installed in Windows."); return 1; }
            var done = new ManualResetEvent(false);
            using (var rec = new SpeechRecognitionEngine(info)) {
                rec.LoadGrammar(new DictationGrammar());
                // a command grammar next to free dictation: common desktop commands are matched exactly instead of guessed
                var verbs = new Choices("open", "close", "minimize", "maximize", "restore", "focus", "switch to", "go to", "launch", "start", "quit", "show", "hide");
                var apps = new Choices("notepad", "chrome", "google chrome", "edge", "firefox", "spotify", "file explorer", "explorer", "calculator", "settings",
                    "word", "excel", "powerpoint", "outlook", "discord", "whatsapp", "telegram", "steam", "vs code", "visual studio code", "claude", "youtube",
                    "paint", "terminal", "command prompt", "powershell", "task manager", "control panel", "camera", "photos", "this window", "everything", "all windows");
                var follow = new Choices("minimize it", "maximize it", "close it", "open a new tab", "new tab", "focus it");
                var gb = new GrammarBuilder(verbs); gb.Append(apps);
                var tail = new GrammarBuilder("and"); tail.Append(follow); gb.Append(tail, 0, 1);
                var cmd = new Grammar(gb) { Weight = 0.8f, Priority = 1 }; rec.LoadGrammar(cmd);
                var tab = new Grammar(new GrammarBuilder(new Choices("new tab", "open a new tab", "close tab", "close this tab", "go back", "scroll down", "scroll up", "stop", "cancel"))) { Weight = 0.8f, Priority = 1 }; rec.LoadGrammar(tab);
                if (args.Length > 0) rec.SetInputToWaveFile(args[0]); else rec.SetInputToDefaultAudioDevice();
                rec.InitialSilenceTimeout = TimeSpan.FromSeconds(8);
                rec.EndSilenceTimeout = TimeSpan.FromMilliseconds(700);
                rec.BabbleTimeout = TimeSpan.FromSeconds(15);
                int last = 0;
                rec.AudioLevelUpdated += (s, e) => { int now = Environment.TickCount; if (now - last >= 60) { last = now; Say("level", "v", e.AudioLevel.ToString(CultureInfo.InvariantCulture)); } };
                rec.SpeechHypothesized += (s, e) => Say("partial", "text", e.Result.Text);
                rec.RecognizeCompleted += (s, e) => {
                    if (e.Error != null) Say("error", "text", e.Error.Message);
                    else if (e.Result != null && !string.IsNullOrWhiteSpace(e.Result.Text))
                        // sure enough and made of real words: send it; otherwise let the user check it first
                        Say(e.Result.Confidence >= 0.35f && System.Text.RegularExpressions.Regex.IsMatch(e.Result.Text, "[A-Za-z]{2,}") ? "final" : "unsure", "text", e.Result.Text);
                    else Say("none");
                    done.Set();
                };
                // "stop" on stdin ends listening early (the user started typing or pressed Esc)
                new Thread(() => { try { string l; while ((l = Console.In.ReadLine()) != null) if (l.Trim() == "stop") { rec.RecognizeAsyncCancel(); break; } } catch { } }) { IsBackground = true }.Start();
                rec.RecognizeAsync(RecognizeMode.Single);
                Say("ready");
                done.WaitOne();
            }
            return 0;
        } catch (Exception ex) { Say("error", "text", ex.Message); return 1; }
    }
}

// Whisper mode: record the microphone (16 kHz mono), detect when the user starts and stops talking,
// then send the clip to the local whisper-server and print what it heard.
static class Whisper {
    [StructLayout(LayoutKind.Sequential)] struct WAVEFORMATEX { public ushort wFormatTag, nChannels; public uint nSamplesPerSec, nAvgBytesPerSec; public ushort nBlockAlign, wBitsPerSample, cbSize; }
    [StructLayout(LayoutKind.Sequential)] struct WAVEHDR { public IntPtr lpData; public uint dwBufferLength, dwBytesRecorded; public IntPtr dwUser; public uint dwFlags, dwLoops; public IntPtr lpNext, reserved; }
    [DllImport("winmm.dll")] static extern int waveInOpen(out IntPtr h, uint dev, ref WAVEFORMATEX f, IntPtr cb, IntPtr inst, uint flags);
    [DllImport("winmm.dll")] static extern int waveInPrepareHeader(IntPtr h, IntPtr hdr, uint size);
    [DllImport("winmm.dll")] static extern int waveInUnprepareHeader(IntPtr h, IntPtr hdr, uint size);
    [DllImport("winmm.dll")] static extern int waveInAddBuffer(IntPtr h, IntPtr hdr, uint size);
    [DllImport("winmm.dll")] static extern int waveInStart(IntPtr h);
    [DllImport("winmm.dll")] static extern int waveInReset(IntPtr h);
    [DllImport("winmm.dll")] static extern int waveInClose(IntPtr h);
    const uint WAVE_MAPPER = 0xFFFFFFFF, WHDR_DONE = 1;
    const int RATE = 16000, CHUNK = 1600;   // 50 ms of 16-bit mono
    static volatile bool stop;

    static void Say(string t, string k = null, string v = null) {
        string extra = k == null ? "" : k == "v" ? ",\"v\":" + v : ",\"" + k + "\":\"" + v.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", " ").Replace("\n", " ") + "\"";
        lock (typeof(Whisper)) { Console.Out.WriteLine("{\"t\":\"" + t + "\"" + extra + "}"); Console.Out.Flush(); }
    }

    public static int Run(string url) {
        new Thread(() => { try { string l; while ((l = Console.In.ReadLine()) != null) if (l.Trim() == "stop") { stop = true; break; } } catch { } }) { IsBackground = true }.Start();
        var fmt = new WAVEFORMATEX { wFormatTag = 1, nChannels = 1, nSamplesPerSec = RATE, nAvgBytesPerSec = RATE * 2, nBlockAlign = 2, wBitsPerSample = 16 };
        IntPtr h;
        if (waveInOpen(out h, WAVE_MAPPER, ref fmt, IntPtr.Zero, IntPtr.Zero, 0) != 0) { Say("error", "text", "Could not open the microphone."); return 1; }
        int n = 8, hs = Marshal.SizeOf(typeof(WAVEHDR));
        var hdrs = new IntPtr[n];
        for (int i = 0; i < n; i++) {
            var w = new WAVEHDR { lpData = Marshal.AllocHGlobal(CHUNK), dwBufferLength = CHUNK };
            hdrs[i] = Marshal.AllocHGlobal(hs); Marshal.StructureToPtr(w, hdrs[i], false);
            waveInPrepareHeader(h, hdrs[i], (uint)hs); waveInAddBuffer(h, hdrs[i], (uint)hs);
        }
        // mute the speakers while listening so music and videos can't get into the mic; restored as soon as recording ends
        bool muted = false;
        try { if (!Speakers.Muted()) { Speakers.Mute(true); muted = true; Say("muted"); } } catch { }
        waveInStart(h);
        Say("ready");
        var pre = new System.Collections.Generic.Queue<byte[]>();      // last 400 ms before speech starts
        var clip = new MemoryStream();
        double noise = 0, peak = 0; int chunks = 0, quiet = 0, voiced = 0; bool talking = false; int next = 0;
        while (!stop) {
            var w = (WAVEHDR)Marshal.PtrToStructure(hdrs[next], typeof(WAVEHDR));
            if ((w.dwFlags & WHDR_DONE) == 0) { Thread.Sleep(5); continue; }
            var buf = new byte[w.dwBytesRecorded]; Marshal.Copy(w.lpData, buf, 0, buf.Length);
            waveInAddBuffer(h, hdrs[next], (uint)hs); next = (next + 1) % n; chunks++;
            double sum = 0; for (int i = 0; i + 1 < buf.Length; i += 2) { short x = (short)(buf[i] | buf[i + 1] << 8); sum += (double)x * x; }
            double rms = Math.Sqrt(sum / Math.Max(1, buf.Length / 2));
            if (chunks <= 6) noise = noise == 0 ? rms : Math.Min(noise, rms) * 0.5 + noise * 0.5;   // learn the room's background level
            else if (!talking) noise = noise * 0.97 + Math.Min(rms, noise * 2) * 0.03;
            Say("level", "v", ((int)Math.Min(100, rms / 60)).ToString());
            double on = Math.Max(noise * 2.8, 350), off = Math.Max(noise * 1.8, 250);
            if (!talking) {
                pre.Enqueue(buf); if (pre.Count > 8) pre.Dequeue();
                if (rms > on) { if (++voiced >= 2) { talking = true; foreach (var b in pre) clip.Write(b, 0, b.Length); pre.Clear(); Say("hearing"); } }
                else voiced = 0;
                if (chunks > 20 * 8) { Say("none"); break; }        // 8 s and nothing said
            } else {
                clip.Write(buf, 0, buf.Length);
                // the user's voice sets the bar: when the level falls well under it (back to music, a fan, a TV), the sentence is over
                peak = Math.Max(peak * 0.995, rms);
                double end = Math.Max(off, Math.Max(peak * 0.28, noise * 1.5));
                quiet = rms < end ? quiet + 1 : 0;
                if (quiet >= 10 || clip.Length > RATE * 2 * 12) break;   // 0.5 s under the bar ends it (12 s max)
            }
        }
        if (muted) { try { Speakers.Mute(false); } catch { } Say("unmuted"); }
        waveInReset(h);
        foreach (var p in hdrs) waveInUnprepareHeader(h, p, (uint)hs);
        waveInClose(h);
        if (stop || !talking) { if (stop) Say("none"); return 0; }
        Say("busy");
        try {
            string text = Transcribe(url, Wav(clip.ToArray()));
            text = System.Text.RegularExpressions.Regex.Replace(text, @"\[[^\]]*\]|\([^)]*\)", "").Trim();
            if (text.Length == 0) Say("none"); else Say("final", "text", text);
        } catch (Exception ex) { Say("error", "text", "Whisper is not responding: " + ex.Message); return 1; }
        return 0;
    }

    internal static byte[] Wav(byte[] pcm) {
        var m = new MemoryStream(); var w = new BinaryWriter(m);
        w.Write("RIFF".ToCharArray()); w.Write(36 + pcm.Length); w.Write("WAVEfmt ".ToCharArray()); w.Write(16); w.Write((short)1); w.Write((short)1);
        w.Write(RATE); w.Write(RATE * 2); w.Write((short)2); w.Write((short)16); w.Write("data".ToCharArray()); w.Write(pcm.Length); w.Write(pcm);
        return m.ToArray();
    }

    internal static string Transcribe(string url, byte[] wav, string prompt = null) {
        string bnd = "----arrow" + DateTime.Now.Ticks;
        var body = new MemoryStream(); var enc = System.Text.Encoding.UTF8;
        Action<string> put = s => { var b = enc.GetBytes(s); body.Write(b, 0, b.Length); };
        put("--" + bnd + "\r\nContent-Disposition: form-data; name=\"response_format\"\r\n\r\ntext\r\n");
        put("--" + bnd + "\r\nContent-Disposition: form-data; name=\"temperature\"\r\n\r\n0\r\n");
        if (!string.IsNullOrEmpty(prompt)) put("--" + bnd + "\r\nContent-Disposition: form-data; name=\"prompt\"\r\n\r\n" + prompt + "\r\n");
        put("--" + bnd + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.wav\"\r\nContent-Type: audio/wav\r\n\r\n");
        body.Write(wav, 0, wav.Length); put("\r\n--" + bnd + "--\r\n");
        var req = (HttpWebRequest)WebRequest.Create(url); req.Method = "POST"; req.Proxy = null; req.Timeout = 30000;
        req.ContentType = "multipart/form-data; boundary=" + bnd;
        var data = body.ToArray(); req.ContentLength = data.Length;
        using (var s = req.GetRequestStream()) s.Write(data, 0, data.Length);
        using (var r = new StreamReader(req.GetResponse().GetResponseStream(), enc)) return r.ReadToEnd();
    }
}

// Stream mode (live dictation): records until told to stop or the user goes quiet, prints live "partial" text every ~700 ms for the
// current segment, and a "segment" line whenever a pause (>= 700 ms) or the 12 s limit closes it. Ends with {"t":"end"}.
// --stream-file <url> <wav> feeds a 16 kHz mono 16-bit WAV through the same pipeline in simulated real time (tests).
// Trigger words: phrases from the file named by ARROW_TRIGGERS (one per line). Windows' own recognizer matches them
// the moment they are said, so the app can act before Whisper has even started.
// Talking over a spoken reply: while Arrow talks the mic stays open, and a voice well above the reply's own echo cuts it off.
static class Barge {
    static double echo; static int loud, n; static readonly Queue<byte[]> tail = new Queue<byte[]>();
    public static void Reset() { echo = 0; loud = 0; n = 0; tail.Clear(); }
    /** the last 500 ms, so the first words said over the reply still reach Whisper */
    public static byte[][] Tail() { return tail.ToArray(); }
    public static bool Hear(byte[] b) {
        tail.Enqueue(b); if (tail.Count > 10) tail.Dequeue();
        double s = 0; for (int i = 0; i + 1 < b.Length; i += 2) { short v = (short)(b[i] | (b[i + 1] << 8)); s += (double)v * v; }
        double r = Math.Sqrt(s / Math.Max(1, b.Length / 2));
        if (++n <= 6) { echo = Math.Max(echo, r); return false; }        // first 300 ms: how loud the reply sounds in the mic
        if (r > Math.Max(900, echo * 2.2)) loud++;
        else { loud = Math.Max(0, loud - 1); echo = Math.Max(r, echo * 0.97); }
        return loud >= 5;                                                // 250 ms of a clearly louder voice
    }
}

static class Triggers {
    public const float Min = 0.78f;
    public static string[] Load() {
        var f = Environment.GetEnvironmentVariable("ARROW_TRIGGERS");
        if (string.IsNullOrEmpty(f) || !File.Exists(f)) return new string[0];
        return File.ReadAllLines(f).Select(l => l.Trim().ToLowerInvariant()).Where(l => l.Length >= 3).Distinct().ToArray();
    }
    /** its own recognizer (a catch-all grammar next to it would win); feed it with the returned stream, null if no triggers */
    public static Wake.PStream Start(Action<string> fire) {
        try {
            var words = Load(); Console.Error.WriteLine("triggers: " + words.Length);
            var info = words.Length == 0 ? null : SpeechRecognitionEngine.InstalledRecognizers().FirstOrDefault(r => r.Culture.Name.StartsWith("en"));
            if (info == null) return null;
            var ps = new Wake.PStream(); var rec = new SpeechRecognitionEngine(info);
            rec.LoadGrammar(new Grammar(new GrammarBuilder(new Choices(words))));
            rec.SetInputToAudioStream(ps, new SpeechAudioFormatInfo(16000, AudioBitsPerSample.Sixteen, AudioChannel.Mono));
            rec.EndSilenceTimeout = TimeSpan.FromMilliseconds(250);
            rec.SpeechRecognized += (s, e) => { Console.Error.WriteLine("trigger? '" + e.Result.Text + "' conf " + e.Result.Confidence); if (e.Result.Confidence >= Min) fire(e.Result.Text); };
            rec.RecognizeAsync(RecognizeMode.Multiple);
            return ps;
        } catch (Exception ex) { Console.Error.WriteLine("triggers off: " + ex.Message); return null; }
    }
}

static class Dictation {
    [StructLayout(LayoutKind.Sequential)] struct WAVEFORMATEX { public ushort wFormatTag, nChannels; public uint nSamplesPerSec, nAvgBytesPerSec; public ushort nBlockAlign, wBitsPerSample, cbSize; }
    [StructLayout(LayoutKind.Sequential)] struct WAVEHDR { public IntPtr lpData; public uint dwBufferLength, dwBytesRecorded; public IntPtr dwUser; public uint dwFlags, dwLoops; public IntPtr lpNext, reserved; }
    [DllImport("winmm.dll")] static extern int waveInOpen(out IntPtr h, uint dev, ref WAVEFORMATEX f, IntPtr cb, IntPtr inst, uint flags);
    [DllImport("winmm.dll")] static extern int waveInPrepareHeader(IntPtr h, IntPtr hdr, uint size);
    [DllImport("winmm.dll")] static extern int waveInUnprepareHeader(IntPtr h, IntPtr hdr, uint size);
    [DllImport("winmm.dll")] static extern int waveInAddBuffer(IntPtr h, IntPtr hdr, uint size);
    [DllImport("winmm.dll")] static extern int waveInStart(IntPtr h);
    [DllImport("winmm.dll")] static extern int waveInReset(IntPtr h);
    [DllImport("winmm.dll")] static extern int waveInClose(IntPtr h);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    const int RATE = 16000, BPS = 32000, CHUNK = 1600;   // CHUNK = 50 ms of 16-bit mono
    static volatile bool stop, paused;
    static readonly System.Diagnostics.Stopwatch Clock = System.Diagnostics.Stopwatch.StartNew();

    static void Log(string s) { Console.Error.WriteLine("[+" + Clock.ElapsedMilliseconds + "ms] " + s); }
    static void Say(string t, string text = null, int v = -1) {
        string extra = "";
        if (text != null) {
            var sb = new System.Text.StringBuilder();
            foreach (char c in text) { if (c == '\\' || c == '"') sb.Append('\\').Append(c); else if (c < ' ') sb.Append(' '); else sb.Append(c); }
            extra = ",\"text\":\"" + sb + "\"";
        } else if (v >= 0) extra = ",\"v\":" + v;
        lock (typeof(Whisper)) { Console.Out.WriteLine("{\"t\":\"" + t + "\"" + extra + "}"); Console.Out.Flush(); }
        Log("out " + t + (text != null ? " " + text : ""));
    }
    static bool Down(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }
    static string Clean(string s) {
        s = System.Text.RegularExpressions.Regex.Replace(s ?? "", @"\[[^\]]*\]|\([^)]*\)", " ");
        return System.Text.RegularExpressions.Regex.Replace(s, @"\s+", " ").Trim();
    }

    // The segmentation / partial pipeline. Feed() gets 50 ms chunks; Tick() is called often; Finish() closes the utterance.
    class Pipe {
        string url; MemoryStream all = new MemoryStream();
        System.Collections.Generic.List<int> ends = new System.Collections.Generic.List<int>();
        System.Collections.Generic.List<double> lv = new System.Collections.Generic.List<double>();
        int segStart = 0, segNo = 0, sentLen = -1, voiced = 0, chunks = 0, lastTick = 0; int inflight = 0;
        bool segVoice = false; double noise = 0, peak = 0; string prev = "";
        public bool EverSpoke = false; public int Silent = 0;
        System.Collections.Concurrent.BlockingCollection<Action> q = new System.Collections.Concurrent.BlockingCollection<Action>();
        Thread worker;
        public Pipe(string u) {
            url = u;
            worker = new Thread(() => { foreach (var a in q.GetConsumingEnumerable()) { try { a(); } catch (Exception ex) { Log("job error " + ex.Message); } } }) { IsBackground = true };
            worker.Start();
        }
        public void Feed(byte[] buf) {
            all.Write(buf, 0, buf.Length); ends.Add((int)all.Length); chunks++;
            double sum = 0; for (int i = 0; i + 1 < buf.Length; i += 2) { short x = (short)(buf[i] | buf[i + 1] << 8); sum += (double)x * x; }
            double rms = Math.Sqrt(sum / Math.Max(1, buf.Length / 2)); lv.Add(rms);
            Say("level", null, (int)Math.Min(100, rms / 60));
            if (chunks <= 6) noise = noise == 0 ? rms : Math.Min(noise, rms) * 0.5 + noise * 0.5;
            double on = Math.Max(noise * 2.8, 350), off = Math.Max(noise * 1.8, 250);
            if (!segVoice) {
                if (Silent > 0 || voiced == 0) noise = noise * 0.97 + Math.Min(rms, noise * 2) * 0.03;
                if (rms > on) { if (++voiced >= 2) { segVoice = true; peak = rms; if (!EverSpoke) { EverSpoke = true; Say("hearing"); } } }
                else voiced = 0;
            }
            peak = Math.Max(peak * 0.995, rms);
            double end = Math.Max(off, Math.Max(peak * 0.28, noise * 1.5));
            Silent = rms < end ? Silent + 1 : 0;
        }
        public void Tick() {
            if (segVoice && Silent >= 14) {          // 700 ms of quiet inside the hold: close the segment
                Commit((int)all.Length); segVoice = false; voiced = 0; return;
            }
            if (!segVoice && all.Length - segStart > 3 * BPS) segStart = (int)all.Length - 12800;   // long idle: keep only 400 ms of lead-in
            if (segVoice && all.Length - segStart > 12 * BPS) {   // too long: cut at the quietest chunk of the last 4 s
                int best = -1; double bv = double.MaxValue;
                for (int i = ends.Count - 1; i >= 0 && ends[i] > all.Length - 4 * BPS; i--)
                    if (ends[i] > segStart + 3 * BPS && lv[i] <= bv) { bv = lv[i]; best = ends[i]; }
                if (best > 0) { Commit(best); return; }
            }
            int now = (int)Clock.ElapsedMilliseconds;
            if (now - lastTick < 700) return;
            lastTick = now;
            if (!segVoice || (int)all.Length == sentLen || Interlocked.CompareExchange(ref inflight, 0, 0) != 0) return;
            sentLen = (int)all.Length;
            byte[] seg = Slice(segStart, sentLen); int mySeg = segNo;
            if (seg.Length < BPS * 3 / 10) return;
            Interlocked.Increment(ref inflight);
            q.Add(() => {
                try {
                    string t = Clean(Whisper.Transcribe(url, Whisper.Wav(seg), prev));
                    if (t.Length > 0 && mySeg == segNo) Say("partial", t);
                } catch (Exception ex) { Log("partial failed: " + ex.Message); }
                finally { Interlocked.Decrement(ref inflight); }
            });
        }
        byte[] Slice(int a, int b) { var all2 = all.GetBuffer(); var r = new byte[Math.Max(0, b - a)]; Array.Copy(all2, a, r, 0, r.Length); return r; }
        void Commit(int endOff) {
            byte[] seg = Slice(segStart, endOff); segStart = endOff; segNo++; sentLen = -1;
            if (seg.Length < BPS * 3 / 10) return;
            Interlocked.Increment(ref inflight);
            q.Add(() => {
                try {
                    string t = Clean(Whisper.Transcribe(url, Whisper.Wav(seg), prev));
                    if (t.Length > 0) { prev = t; Say("segment", t); }
                } catch (Exception ex) { Say("error", "Whisper is not responding: " + ex.Message); }
                finally { Interlocked.Decrement(ref inflight); }
            });
        }
        public void Flush() { if (segVoice) { Commit((int)all.Length); segVoice = false; voiced = 0; } }
        public void Reset() { segStart = (int)all.Length; segNo++; sentLen = -1; segVoice = false; voiced = 0; Silent = 0; noise = 0; peak = 0; chunks = 0; }
        public void Finish() {
            if (segVoice) { Commit((int)all.Length); segVoice = false; }
            q.CompleteAdding(); worker.Join();
            Say("end");
        }
    }

    public static int Run(string url, string wavPath) {
        if (wavPath != null) return RunFile(url, wavPath);
        // stdin: "stop" ends; "pause" / "resume" let the app speak a reply mid-session (mic audio is thrown away while paused)
        new Thread(() => { try { string l; while ((l = Console.In.ReadLine()) != null) { l = l.Trim(); if (l == "stop") { stop = true; break; } else if (l == "pause") paused = true; else if (l == "resume") paused = false; } } catch { } }) { IsBackground = true }.Start();
        var fmt = new WAVEFORMATEX { wFormatTag = 1, nChannels = 1, nSamplesPerSec = RATE, nAvgBytesPerSec = RATE * 2, nBlockAlign = 2, wBitsPerSample = 16 };
        IntPtr h;
        if (waveInOpen(out h, 0xFFFFFFFF, ref fmt, IntPtr.Zero, IntPtr.Zero, 0) != 0) { Say("error", "Could not open the microphone."); return 1; }
        int n = 8, hs = Marshal.SizeOf(typeof(WAVEHDR));
        var hdrs = new IntPtr[n];
        for (int i = 0; i < n; i++) {
            var w = new WAVEHDR { lpData = Marshal.AllocHGlobal(CHUNK), dwBufferLength = CHUNK };
            hdrs[i] = Marshal.AllocHGlobal(hs); Marshal.StructureToPtr(w, hdrs[i], false);
            waveInPrepareHeader(h, hdrs[i], (uint)hs); waveInAddBuffer(h, hdrs[i], (uint)hs);
        }
        bool muted = false, curMuted = false, wasPaused = false, barged = false; int skip = 0; long pausedAt = 0;
        try { if (!Speakers.Muted()) { Speakers.Mute(true); muted = true; curMuted = true; Say("muted"); } } catch { }
        waveInStart(h);
        Say("ready");
        var pipe = new Pipe(url);
        var tps = Triggers.Start(t => Say("trigger", t));
        // a live session: keeps listening across pauses and commands. Ends on "stop" from stdin (Esc, Alt+A again,
        // or after something started playing) or when the user has said nothing for a while.
        int next = 0;
        long t0 = Clock.ElapsedMilliseconds;
        while (!stop) {
            bool p = paused;
            if (p != wasPaused) {
                wasPaused = p;
                if (p) {
                    pausedAt = Clock.ElapsedMilliseconds; pipe.Flush(); Barge.Reset();
                    if (curMuted) { try { Speakers.Mute(false); } catch { } curMuted = false; Say("unmuted"); }
                } else {
                    t0 += Clock.ElapsedMilliseconds - pausedAt;             // paused time doesn't count toward the timeouts
                    if (muted && !curMuted) { try { Speakers.Mute(true); curMuted = true; } catch { } Say("muted"); }
                    pipe.Reset(); skip = 8;                                  // drop the first 400 ms so the end of the spoken reply isn't heard
                    if (barged) { barged = false; skip = 0; foreach (var c in Barge.Tail()) { pipe.Feed(c); if (tps != null) tps.Add(c); } }
                }
            }
            int now = (int)(Clock.ElapsedMilliseconds - t0);
            if (!p) {
                if (now > 900000) break;                                        // 15 min safety cap
                if (pipe.EverSpoke ? pipe.Silent >= 500 : now > 15000) break;   // 25 s of quiet after talking, or 15 s of nothing
            }
            var w = (WAVEHDR)Marshal.PtrToStructure(hdrs[next], typeof(WAVEHDR));
            if ((w.dwFlags & 1) == 0) { Thread.Sleep(5); if (!p) pipe.Tick(); continue; }
            var buf = new byte[w.dwBytesRecorded]; Marshal.Copy(w.lpData, buf, 0, buf.Length);
            waveInAddBuffer(h, hdrs[next], (uint)hs); next = (next + 1) % n;
            if (p && Barge.Hear(buf)) { barged = true; paused = false; Say("barge"); continue; }
            if (p || skip > 0) { if (!p) skip--; continue; }
            pipe.Feed(buf); pipe.Tick();
            if (tps != null) tps.Add(buf);
        }
        if (tps != null) tps.Done();
        waveInReset(h);
        foreach (var p in hdrs) waveInUnprepareHeader(h, p, (uint)hs);
        waveInClose(h);
        if (curMuted) { try { Speakers.Mute(false); } catch { } Say("unmuted"); }   // music back right away, before the last transcription
        pipe.Finish();
        return 0;
    }

    static int RunFile(string url, string path) {
        byte[] d = File.ReadAllBytes(path); int pos = 12, off = -1, len = 0;
        while (pos + 8 <= d.Length) {
            int sz = BitConverter.ToInt32(d, pos + 4);
            if (d[pos] == 'd' && d[pos + 1] == 'a' && d[pos + 2] == 't' && d[pos + 3] == 'a') { off = pos + 8; len = Math.Min(sz, d.Length - off); break; }
            pos += 8 + sz + (sz & 1);
        }
        if (off < 0) { Say("error", "No data chunk in WAV."); return 1; }
        Say("ready");
        var pipe = new Pipe(url); var sw = System.Diagnostics.Stopwatch.StartNew(); int k = 0;
        for (int i = 0; i < len; i += CHUNK, k++) {
            var buf = new byte[Math.Min(CHUNK, len - i)]; Array.Copy(d, off + i, buf, 0, buf.Length);
            pipe.Feed(buf); pipe.Tick();
            int wait = (k + 1) * 50 - (int)sw.ElapsedMilliseconds; if (wait > 0) Thread.Sleep(wait);
        }
        pipe.Finish();
        return 0;
    }
}

// Wake mode: "Hey Arrow". System.Speech listens with a tiny grammar (wake phrase, optionally followed by anything), which is cheap
// when idle; each candidate is confirmed by whisper on a ring buffer of the last seconds, then we wait for ~600 ms of quiet so the
// command right after the wake word is included. Prints {"t":"wake","text":"<command after the wake word>"} and exits 0.
// --wake-file <url> <wav> runs the same detection on a file (tests); prints {"t":"nowake"} if nothing confirmed.
static class Wake {
    [StructLayout(LayoutKind.Sequential)] struct WAVEFORMATEX { public ushort wFormatTag, nChannels; public uint nSamplesPerSec, nAvgBytesPerSec; public ushort nBlockAlign, wBitsPerSample, cbSize; }
    [StructLayout(LayoutKind.Sequential)] struct WAVEHDR { public IntPtr lpData; public uint dwBufferLength, dwBytesRecorded; public IntPtr dwUser; public uint dwFlags, dwLoops; public IntPtr lpNext, reserved; }
    [DllImport("winmm.dll")] static extern int waveInOpen(out IntPtr h, uint dev, ref WAVEFORMATEX f, IntPtr cb, IntPtr inst, uint flags);
    [DllImport("winmm.dll")] static extern int waveInPrepareHeader(IntPtr h, IntPtr hdr, uint size);
    [DllImport("winmm.dll")] static extern int waveInAddBuffer(IntPtr h, IntPtr hdr, uint size);
    [DllImport("winmm.dll")] static extern int waveInStart(IntPtr h);
    const int RATE = 16000, BPS = 32000, CHUNK = 1600, RING = 20 * 32000;
    static volatile bool stop;
    static volatile Cand cand;
    class Cand { public long Start; public float Conf; }
    static readonly System.Text.RegularExpressions.Regex Hit = new System.Text.RegularExpressions.Regex(
        @"\b(?:(?:hey|hi|okay|ok|hay)[\s,.!?\-]*)?(?:arr?ow?|aero)\b(?:[\s,.!?\-]*buddy\b)?", System.Text.RegularExpressions.RegexOptions.IgnoreCase);

    internal class PStream : Stream {
        System.Collections.Concurrent.BlockingCollection<byte[]> q = new System.Collections.Concurrent.BlockingCollection<byte[]>();
        byte[] cur; int off;
        public void Add(byte[] b) { try { q.Add(b); } catch { } }
        public void Done() { try { q.CompleteAdding(); } catch { } }
        // the recognizer treats a short read as end of audio, so block until the whole request is filled
        public override int Read(byte[] b, int o, int c) {
            int got = 0;
            while (got < c) {
                if (cur == null || off >= cur.Length) { try { cur = q.Take(); off = 0; } catch (InvalidOperationException) { break; } }
                int n = Math.Min(c - got, cur.Length - off); Array.Copy(cur, off, b, o + got, n); off += n; got += n;
            }
            read += got; return got;
        }
        public override bool CanRead { get { return true; } }
        public override bool CanSeek { get { return false; } }
        public override bool CanWrite { get { return false; } }
        public override long Length { get { return long.MaxValue; } }
        long read; public override long Position { get { return read; } set { } }
        public override void Flush() { }
        public override long Seek(long o, SeekOrigin r) { return read; }
        public override void SetLength(long v) { throw new NotSupportedException(); }
        public override void Write(byte[] b, int o, int c) { throw new NotSupportedException(); }
    }

    public static int Run(string url, string wavPath) {
        new Thread(() => { try { string l; while ((l = Console.In.ReadLine()) != null) if (l.Trim() == "stop") { stop = true; break; } } catch { } }) { IsBackground = true }.Start();
        var ps = new PStream(); SpeechRecognitionEngine rec = null; int code = 0; bool woke = false;
        try {
            var info = SpeechRecognitionEngine.InstalledRecognizers().FirstOrDefault(r => r.Culture.Name.StartsWith("en"));
            if (info == null) { Ears.Say("error", "text", "No English speech recognizer is installed in Windows."); return 1; }
            byte[] file = null; int fpos = 0; IntPtr h = IntPtr.Zero; IntPtr[] hdrs = null; int n = 40, hs = Marshal.SizeOf(typeof(WAVEHDR)), next = 0;
            if (wavPath != null) {
                byte[] d = File.ReadAllBytes(wavPath); int pos = 12, o = -1, len = 0;
                while (pos + 8 <= d.Length) {
                    int sz = BitConverter.ToInt32(d, pos + 4);
                    if (d[pos] == 'd' && d[pos + 1] == 'a' && d[pos + 2] == 't' && d[pos + 3] == 'a') { o = pos + 8; len = Math.Min(sz, d.Length - o); break; }
                    pos += 8 + sz + (sz & 1);
                }
                if (o < 0) { Ears.Say("error", "text", "No data chunk in WAV."); return 1; }
                file = new byte[len + 3 * BPS]; Array.Copy(d, o, file, 0, len);   // 3 s of silence at the end
            } else {
                var fmt = new WAVEFORMATEX { wFormatTag = 1, nChannels = 1, nSamplesPerSec = RATE, nAvgBytesPerSec = RATE * 2, nBlockAlign = 2, wBitsPerSample = 16 };
                if (waveInOpen(out h, 0xFFFFFFFF, ref fmt, IntPtr.Zero, IntPtr.Zero, 0) != 0) { Ears.Say("error", "text", "Could not open the microphone."); return 1; }
                hdrs = new IntPtr[n];
                for (int i = 0; i < n; i++) {
                    var w = new WAVEHDR { lpData = Marshal.AllocHGlobal(CHUNK), dwBufferLength = CHUNK };
                    hdrs[i] = Marshal.AllocHGlobal(hs); Marshal.StructureToPtr(w, hdrs[i], false);
                    waveInPrepareHeader(h, hdrs[i], (uint)hs); waveInAddBuffer(h, hdrs[i], (uint)hs);
                }
            }
            // grammar: wake phrase alone, or wake phrase + any speech (the command). Ordinary talk doesn't start with it, so it rarely matches.
            var phrases = new Choices("hey arrow", "hi arrow", "okay arrow", "ok arrow", "arrow", "hey arrow buddy", "hi arrow buddy", "okay arrow buddy", "arrow buddy");
            var g1 = new GrammarBuilder(phrases);
            var g2 = new GrammarBuilder(phrases); g2.AppendWildcard();
            rec = new SpeechRecognitionEngine(info);
            rec.LoadGrammar(new Grammar(new GrammarBuilder(new Choices(g1, g2))));
            rec.SetInputToAudioStream(ps, new SpeechAudioFormatInfo(RATE, AudioBitsPerSample.Sixteen, AudioChannel.Mono));
            rec.EndSilenceTimeout = TimeSpan.FromMilliseconds(500); rec.EndSilenceTimeoutAmbiguous = TimeSpan.FromMilliseconds(500);
            rec.SpeechRecognitionRejected += (s, e) => Console.Error.WriteLine("rejected '" + e.Result.Text + "' conf " + e.Result.Confidence);
            rec.SpeechRecognized += (s, e) => {
                Console.Error.WriteLine("heard '" + e.Result.Text + "' conf " + e.Result.Confidence);
                if (e.Result.Confidence < 0.4f) return;
                var a = e.Result.Audio;
                Console.Error.WriteLine("candidate '" + e.Result.Text + "' conf " + e.Result.Confidence + (a == null ? "" : " pos " + a.AudioPosition.TotalSeconds + " dur " + a.Duration.TotalSeconds));
                cand = new Cand { Start = a == null ? -1 : (long)(a.AudioPosition.TotalSeconds * BPS), Conf = e.Result.Confidence };
            };
            rec.SpeechDetected += (s, e) => Console.Error.WriteLine("detected");
            rec.RecognizeCompleted += (s, e) => Console.Error.WriteLine("completed " + e.Error);
            rec.RecognizeAsync(RecognizeMode.Multiple);
            var tps = Triggers.Start(t => Ears.Say("trigger", "text", t));
            if (h != IntPtr.Zero) waveInStart(h);
            Ears.Say("ready");

            var ring = new byte[RING]; long total = 0, candAt = -1;
            double noise = 0, peak = 0; int chunks = 0, quiet = 0;
            Func<Cand, bool> confirm = cc => {
                long end = total, start = cc.Start < 0 ? end - 6 * BPS : cc.Start - BPS / 2;
                start = Math.Max(Math.Max(0, total - RING + BPS / 10), start); if (end - start > 14 * BPS) start = end - 14 * BPS; start &= ~1L;
                var pcm = new byte[end - start]; for (long i = 0; i < pcm.Length; i++) pcm[i] = ring[(start + i) % RING];
                string t = Whisper.Transcribe(url, Whisper.Wav(pcm));
                t = System.Text.RegularExpressions.Regex.Replace(t, @"\[[^\]]*\]|\([^)]*\)", " ");
                t = System.Text.RegularExpressions.Regex.Replace(t, @"\s+", " ").Trim();
                Console.Error.WriteLine("whisper: " + t);
                var m = Hit.Match(t); if (!m.Success) return false;
                string rest = t.Substring(m.Index + m.Length).Trim(' ', ',', '.', '!', '?', ':', ';', '-', '\u2014');
                Ears.Say("wake", "text", rest); return true;
            };
            while (!stop && !woke) {
                byte[] buf;
                if (file != null) {
                    if (fpos >= file.Length) break;
                    buf = new byte[Math.Min(CHUNK, file.Length - fpos)]; Array.Copy(file, fpos, buf, 0, buf.Length); fpos += buf.Length; Thread.Sleep(50);
                } else {
                    var w = (WAVEHDR)Marshal.PtrToStructure(hdrs[next], typeof(WAVEHDR));
                    if ((w.dwFlags & 1) == 0) { Thread.Sleep(10); continue; }
                    buf = new byte[w.dwBytesRecorded]; Marshal.Copy(w.lpData, buf, 0, buf.Length);
                    waveInAddBuffer(h, hdrs[next], (uint)hs); next = (next + 1) % n;
                }
                for (int i = 0; i < buf.Length; i++) ring[(total + i) % RING] = buf[i];
                total += buf.Length; ps.Add(buf); chunks++; if (tps != null) tps.Add(buf);
                double sum = 0; for (int i = 0; i + 1 < buf.Length; i += 2) { short x = (short)(buf[i] | buf[i + 1] << 8); sum += (double)x * x; }
                double rms = Math.Sqrt(sum / Math.Max(1, buf.Length / 2));
                if (chunks <= 6) noise = noise == 0 ? rms : Math.Min(noise, rms) * 0.5 + noise * 0.5;
                else if (rms < Math.Max(noise * 2.8, 350)) noise = noise * 0.97 + Math.Min(rms, noise * 2) * 0.03;
                peak = Math.Max(peak * 0.995, rms);
                quiet = rms < Math.Max(Math.Max(250, noise * 1.8), Math.Max(peak * 0.28, noise * 1.5)) ? quiet + 1 : 0;
                var cc = cand;
                if (cc != null) {
                    if (candAt < 0) candAt = total;
                    if (quiet >= 12 || total - candAt > 8 * BPS) {      // 600 ms of quiet after the phrase (max 8 s): the command is complete
                        cand = null; candAt = -1;
                        if (confirm(cc)) woke = true;
                    }
                }
            }
            if (!woke && !stop && file != null) {
                for (int i = 0; i < 20 && cand == null; i++) Thread.Sleep(100);
                var cc = cand; if (cc != null && confirm(cc)) woke = true;
                if (!woke) Ears.Say("nowake");
            }
        } catch (Exception ex) { Ears.Say("error", "text", ex.Message); Console.Error.WriteLine(ex.StackTrace); code = 1; }
        ps.Done();
        Console.Out.Flush();
        Environment.Exit(code);
        return code;
    }
}

// Text to speech with Windows' own voices.   --say <text> [--voice <name part>]   --voices
static class Voice {
    public static int List() {
        try { using (var s = new SpeechSynthesizer()) foreach (var v in s.GetInstalledVoices()) if (v.Enabled) Console.WriteLine(v.VoiceInfo.Name); return 0; }
        catch (Exception ex) { Ears.Say("error", "text", ex.Message); return 1; }
    }
    public static int Speak(string[] a) {
        string text = a[1], want = null;
        for (int i = 2; i + 1 < a.Length; i++) if (a[i] == "--voice") want = a[i + 1];
        bool wasMuted = false;
        try {
            try { if (Speakers.Muted()) { Speakers.Mute(false); wasMuted = true; } } catch { }
            using (var s = new SpeechSynthesizer()) {
                s.SetOutputToDefaultAudioDevice();
                var names = s.GetInstalledVoices().Where(v => v.Enabled).Select(v => v.VoiceInfo.Name).ToList();
                string pick = null;
                if (want != null) pick = names.FirstOrDefault(x => x.IndexOf(want, StringComparison.OrdinalIgnoreCase) >= 0);
                if (pick == null) foreach (var p in new[] { "Aria", "Jenny", "Guy", "Mark", "Zira", "David" }) { pick = names.FirstOrDefault(x => x.IndexOf(p, StringComparison.OrdinalIgnoreCase) >= 0); if (pick != null) break; }
                if (pick != null) s.SelectVoice(pick);
                s.Rate = 1;
                s.Speak(text);
            }
            return 0;
        } catch (Exception ex) { Ears.Say("error", "text", ex.Message); return 1; }
        finally { if (wasMuted) { try { Speakers.Mute(true); } catch { } } }
    }
}

// The speakers: master volume and mute of the default output device (Core Audio).
static class Speakers {
    [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioEndpointVolume {
        int a(); int b(); int c(); int d();
        int SetMasterVolumeLevelScalar(float l, ref Guid ctx); int e(); int GetMasterVolumeLevelScalar(out float l);
        int f(); int g(); int h(); int i();
        int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid ctx); int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m);
    }
    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice { int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice d); }
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }
    static IAudioEndpointVolume Vol() {
        var e = (IMMDeviceEnumerator)new MMDeviceEnumerator(); IMMDevice d; e.GetDefaultAudioEndpoint(0, 1, out d);
        var g = typeof(IAudioEndpointVolume).GUID; object o; d.Activate(ref g, 23, IntPtr.Zero, out o); return (IAudioEndpointVolume)o;
    }
    public static bool Muted() { bool m; Vol().GetMute(out m); return m; }
    public static void Mute(bool m) { var g = Guid.Empty; Vol().SetMute(m, ref g); }
    public static int Level() { float l; Vol().GetMasterVolumeLevelScalar(out l); return (int)Math.Round(l * 100); }
    public static void Set(int pct) { var g = Guid.Empty; Vol().SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, pct)) / 100f, ref g); }
    // --speakers get | mute | unmute | 50 | +10 | -10   -> prints {"volume":N,"muted":bool}
    public static int Cli(string a) {
        try {
            if (a == "mute") Mute(true);
            else if (a == "unmute") Mute(false);
            else if (a.StartsWith("+") || a.StartsWith("-")) { Set(Level() + int.Parse(a)); Mute(false); }
            else if (a != "get") { Set(int.Parse(a)); Mute(false); }
            Console.WriteLine("{\"volume\":" + Level() + ",\"muted\":" + (Muted() ? "true" : "false") + "}");
            return 0;
        } catch (Exception ex) { Console.WriteLine("{\"error\":\"" + ex.Message.Replace("\"", "'") + "\"}"); return 1; }
    }
}
