using System;
using System.IO;
using System.IO.Compression;
using System.Globalization;
using System.Collections.Generic;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Windows.Forms;


using FreeMote;

internal static class RenderPortraitDetail
{
    private const int TightWidth = 4096;
    private const int TightHeight = 2560;
    private const int TallTightHeight = 2688;

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool SetDllDirectory(string directory);

    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length == 1 && args[0] == "--capabilities")
        {
            Console.WriteLine("motion30");
            return 0;
        }
        if (args.Length < 5 || args.Length > 9 || (args.Length >= 6 && args[5] != "--mouth"))
            return 2;
        Predicate<float> useNeutralEyebrow = null;
        bool tightCrop = false;
        bool compactMotion = false;
        bool sharpMotion = false;
        bool directTiles = false;
        int tightHeight = TightHeight;
        for (int index = 6; index < args.Length; index++)
        {
            if (args[index] == "--neutral-smile-eyebrows") useNeutralEyebrow = value => value >= 31f && value <= 49f;
            else if (args[index] == "--neutral-sad-eyebrow") useNeutralEyebrow = value => value == 30f;
            else if (args[index].StartsWith("--neutral-eyebrow=", StringComparison.Ordinal))
            {
                string[] fields = args[index].Substring("--neutral-eyebrow=".Length).Split(',');
                var selected = new float[fields.Length];
                for (int field = 0; field < fields.Length; field++)
                    if (!float.TryParse(fields[field], NumberStyles.Float, CultureInfo.InvariantCulture,
                        out selected[field])) return 2;
                useNeutralEyebrow = value => Array.IndexOf(selected, value) >= 0;
            }
            else if (args[index] == "--tight-crop") tightCrop = true;
            else if (args[index] == "--tall-tight-crop")
            {
                tightCrop = true;
                tightHeight = TallTightHeight;
            }
            else if (args[index] == "--motion-30") compactMotion = true;
            else if (args[index] == "--sharp-motion") sharpMotion = true;
            else if (args[index] == "--direct-tiles") directTiles = true;
            else return 2;
        }
        string libraryDir = args[2];
        AppDomain.CurrentDomain.AssemblyResolve += (sender, eventArgs) =>
        {
            string assemblyPath = Path.Combine(libraryDir, new AssemblyName(eventArgs.Name).Name + ".dll");
            return File.Exists(assemblyPath) ? Assembly.LoadFrom(assemblyPath) : null;
        };
        if (!SetDllDirectory(libraryDir))
            throw new InvalidOperationException("Could not select the FreeMote library directory.");
        try
        {
            return Run(args[0], args[1], args[3], int.Parse(args[4], CultureInfo.InvariantCulture),
                args.Length >= 6, useNeutralEyebrow, tightCrop || sharpMotion, compactMotion || sharpMotion, sharpMotion,
                directTiles || compactMotion || sharpMotion, tightHeight);
        }
        catch (Exception error)
        {
            for (Exception current = error; current != null; current = current.InnerException)
            {
                Console.Error.WriteLine(current.GetType().FullName);
                Console.Error.WriteLine(current.Message);
                Console.Error.WriteLine(current.StackTrace);
            }
            return 1;
        }
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static int Run(string modelFile, string output, string plan, int size, bool sampleMouth,
        Predicate<float> useNeutralEyebrow, bool tightCrop, bool compactMotion, bool sharpMotion, bool directTiles,
        int tightHeight)
    {
        int cropQuarters = sharpMotion ? 3 : compactMotion ? 2 : 4;
        int width = tightCrop ? TightWidth * cropQuarters / 4 : size;
        int height = tightCrop ? tightHeight * cropQuarters / 4 : size;
        int ticksPerFrame = compactMotion ? 2 : 4;
        var renderWindow = new NativeWindow();
        renderWindow.CreateHandle(new CreateParams { Caption = "Character offline export", Width = width, Height = height });
        try
        {
            using (var emote = new Emote(renderWindow.Handle, width, height, true))
            {
                emote.EmoteInit();
                var player = emote.CreatePlayer("Portrait", modelFile);
                float left = player.GetCharaProfile("boundsLeft");
                float right = player.GetCharaProfile("boundsRight");
                float top = player.GetCharaProfile("boundsTop");
                float bottom = player.GetCharaProfile("boundsBottom");
                float scale = Math.Min((size * .975f) / (right - left), (size * .975f) / (bottom - top));
                if (float.IsNaN(scale) || float.IsInfinity(scale) || scale <= 0)
                    throw new InvalidDataException("The model profile has no usable bounds.");
                player.SetScale(scale, 0, 0);
                // The tight viewport keeps the virtual model scale but covers only its centered upper band.
                player.SetCoord(-(left + right) * scale / 2f, -(top + bottom) * scale / 2f + (size - height) / 2f);
                player.SetSmoothing(true);
                player.Show();
                var defaults = new Dictionary<string, float>();
                for (uint variable = 0; variable < player.CountVariables(); variable++)
                {
                    string variableLabel = player.GetVariableLabelAt(variable);
                    if (variableLabel != null && !defaults.ContainsKey(variableLabel))
                        defaults.Add(variableLabel, player.GetVariable(variableLabel));
                }
                var controls = ReadSelectors(Path.ChangeExtension(plan, ".controls.tsv"));
                var baseline = new Dictionary<string, float>();
                string baselinePath = Path.ChangeExtension(plan, ".baseline.tsv");
                if (File.Exists(baselinePath))
                {
                    foreach (string definition in File.ReadLines(baselinePath))
                    {
                        string[] parts = definition.Split('\t');
                        baseline.Add(parts[0], float.Parse(parts[1], CultureInfo.InvariantCulture));
                    }
                }
                foreach (string line in File.ReadLines(plan))
                {
                    string[] columns = line.Split('\t');
                    string timelineDirectory = Path.Combine(output, columns[0]);
                    Directory.CreateDirectory(timelineDirectory);
                    int frameCount = int.Parse(columns[2], CultureInfo.InvariantCulture);
                    player.StopTimeline("");
                    bool isSelector = columns.Length >= 7 && !columns[6].StartsWith("@", StringComparison.Ordinal);
                    Action updateSelectors = null;
                    if (columns.Length >= 7 && !isSelector)
                    {
                        string[] labels = columns[6].Substring(1).Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries);
                        updateSelectors = () => ApplySelectors(player, controls, labels);
                        player.SetVariables(defaults, 0, 0);
                    }
                    if (isSelector)
                        player.SetVariables(defaults, 0, 0);
                    player.SetVariable("fade_z", 256);
                    player.SetVariable("arm_type", 0, 0, 0);
                    player.SetVariable("arm_type_a", 0, 0, 0);
                    player.SetVariable("arm_type_b", 0, 0, 0);
                    if (baseline.Count > 0)
                        player.SetVariables(baseline, 0, 0);
                    if (columns.Length >= 10 && !string.IsNullOrEmpty(columns[8]))
                    {
                        player.PlayTimeline(columns[8], TimelinePlayFlags.TIMELINE_PLAY_PARALLEL);
                        Advance(emote, 24, updateSelectors);
                    }
                    if (!string.IsNullOrEmpty(columns[4]))
                        player.PlayTimeline(columns[4], GetPlayFlags(columns.Length >= 10, columns.Length >= 10 && columns[9] == "1"));
                    int setupTicks = columns.Length >= 8 ? int.Parse(columns[7], CultureInfo.InvariantCulture) : 24;
                    Advance(emote, setupTicks, columns.Length >= 8 ? updateSelectors : null);
                    if (columns.Length >= 12 && columns[10].Length > 0)
                    {
                        AssignVariables(player, columns[10]);
                        Advance(emote, 1, updateSelectors);
                    }
                    string label = columns[1];
                    if (isSelector)
                        AssignVariables(player, columns[6]);
                    else if (columns.Length >= 12 && columns[11].Length > 0)
                        AssignVariables(player, columns[11]);
                    else if (label.Length > 0)
                        player.PlayTimeline(label, GetPlayFlags(columns.Length >= 10, columns[3] == "1"));
                    if (updateSelectors != null)
                        updateSelectors();
                    if (frameCount == 1)
                    {
                        Advance(emote, int.Parse(columns[5], CultureInfo.InvariantCulture), updateSelectors);
                        SaveSample(emote, player, timelineDirectory, "000", width, height, size, sampleMouth, useNeutralEyebrow, directTiles);
                        continue;
                    }
                    for (int frame = 0; frame < frameCount; frame++)
                    {
                        SaveSample(emote, player, timelineDirectory, frame.ToString("D3"), width, height, size, sampleMouth, useNeutralEyebrow, directTiles);
                        Advance(emote, ticksPerFrame, updateSelectors);
                    }
                }
            }
        }
        finally
        {
            renderWindow.DestroyHandle();
        }
        return 0;
    }

    private static TimelinePlayFlags GetPlayFlags(bool parallel, bool difference)
    {
        return (parallel ? TimelinePlayFlags.TIMELINE_PLAY_PARALLEL : TimelinePlayFlags.NONE)
            | (difference ? TimelinePlayFlags.TIMELINE_PLAY_DIFFERENCE : TimelinePlayFlags.NONE);
    }

    private static void AssignVariables(EmotePlayer player, string assignments)
    {
        foreach (string assignment in assignments.Split(','))
        {
            string[] pair = assignment.Split('=');
            player.SetVariable(pair[0], float.Parse(pair[1], CultureInfo.InvariantCulture), 0, 0);
        }
    }

    private sealed class SelectorOption
    {
        public string Target;
        public float Lower;
        public float Upper;
        public float OnValue;
        public float OffValue;
    }

    private static Dictionary<string, List<SelectorOption>> ReadSelectors(string path)
    {
        var result = new Dictionary<string, List<SelectorOption>>();
        if (!File.Exists(path))
            return result;
        foreach (string line in File.ReadLines(path))
        {
            string[] columns = line.Split('\t');
            List<SelectorOption> options;
            if (!result.TryGetValue(columns[0], out options))
            {
                options = new List<SelectorOption>();
                result.Add(columns[0], options);
            }
            options.Add(new SelectorOption {
                Target = columns[1],
                Lower = float.Parse(columns[2], CultureInfo.InvariantCulture),
                Upper = float.Parse(columns[3], CultureInfo.InvariantCulture),
                OnValue = float.Parse(columns[4], CultureInfo.InvariantCulture),
                OffValue = float.Parse(columns[5], CultureInfo.InvariantCulture)
            });
        }
        return result;
    }

    private static void ApplySelectors(EmotePlayer player, Dictionary<string, List<SelectorOption>> controls, string[] labels)
    {
        foreach (string label in labels)
        {
            float value = player.GetVariable(label);
            foreach (SelectorOption option in controls[label])
            {
                bool selected = value >= option.Lower && value <= option.Upper;
                float target = selected ? option.OnValue : option.OffValue;
                if (player.GetVariable(option.Target) != target)
                    player.SetVariable(option.Target, target, 0, 0);
            }
        }
    }

    private static void Advance(Emote emote, int ticks, Action step = null)
    {
        for (int tick = 0; tick < ticks; tick++)
        {
            emote.Update(1000f / 60f);
            if (step != null)
                step();
        }
    }
    private static readonly float[] MouthApertures = { 0, 2, 5 };

    private static void SaveSample(Emote emote, EmotePlayer player, string directory, string frame, int width, int height,
        int size, bool sampleMouth, Predicate<float> useNeutralEyebrow, bool directTiles)
    {
        if (!sampleMouth)
        {
            SaveFrame(emote, Path.Combine(directory, frame + ".bgra"), width, height);
            return;
        }

        var saved = new Dictionary<string, float>();
        foreach (string variable in new[] { "face_talk", "face_eye_open", "face_eye_open_l", "face_eye_open_r" })
            saved.Add(variable, player.GetVariable(variable));
        if (useNeutralEyebrow != null)
        {
            float eyebrow = player.GetVariable("face_eyebrow");
            // The selected rigs have unfinished red textures for these eyebrow controls.
            if (useNeutralEyebrow(eyebrow))
            {
                saved.Add("face_eyebrow", eyebrow);
                player.SetVariable("face_eyebrow", 0f, 0, 0);
            }
        }

        // Each sample is taken at the exact same timeline tick. Keeping the original eye
        // values for the first three states preserves the authored expression or gesture.
        byte[] baseSample = null;
        for (int eyes = 0; eyes < 2; eyes++)
        {
            if (eyes != 0)
                foreach (string variable in new[] { "face_eye_open", "face_eye_open_l", "face_eye_open_r" })
                    player.SetVariable(variable, 10f, 0, 0);
            for (int mouth = 0; mouth < MouthApertures.Length; mouth++)
            {
                player.SetVariable("face_talk", MouthApertures[mouth], 0, 0);
                emote.Update(0);
                string name = Path.Combine(directory, frame + "-" + (eyes * MouthApertures.Length + mouth));
                byte[] pixels = emote.RenderToBuffer(width, height);
                if (directTiles)
                {
                    SaveTile(name + ".tile", pixels, baseSample, width, height, size, eyes != 0);
                    if (baseSample == null)
                        baseSample = pixels;
                }
                else
                {
                    using (var output = File.Create(name + ".bgra.gz"))
                    using (var compressed = new GZipStream(output, CompressionLevel.Fastest))
                        compressed.Write(pixels, 0, pixels.Length);
                }
            }
        }
        foreach (var value in saved)
            player.SetVariable(value.Key, value.Value, 0, 0);
        emote.Update(0);
    }

    private static bool IsTilePixel(byte[] pixels, byte[] reference, int offset)
    {
        if (reference == null)
            return pixels[offset + 3] != 0;
        return pixels[offset] != reference[offset] || pixels[offset + 1] != reference[offset + 1] ||
               pixels[offset + 2] != reference[offset + 2] || pixels[offset + 3] != reference[offset + 3];
    }

    // Keep only the body bounds or visible differential patch in the transient files.
    // Both branches use the same alpha and channel checks as the legacy Python packer.
    private static void SaveTile(string path, byte[] pixels, byte[] reference, int width, int height, int size, bool face)
    {
        int left = width, top = height, right = 0, bottom = 0;
        int stride = width * 4;
        for (int y = 0; y < height; y++)
        {
            int row = y * stride;
            int first = 0;
            while (first < width && !IsTilePixel(pixels, reference, row + first * 4))
                first++;
            if (first == width)
                continue;
            int last = width - 1;
            while (last > first && !IsTilePixel(pixels, reference, row + last * 4))
                last--;
            left = Math.Min(left, first);
            top = Math.Min(top, y);
            right = Math.Max(right, last + 1);
            bottom = y + 1;
        }
        int tileWidth = right - left;
        int tileHeight = bottom - top;
        bool valid = tileWidth > 0 && tileHeight > 0;
        if (reference != null)
            valid = valid && tileWidth <= (face ? size * .4 : size / 10) &&
                tileHeight <= (face ? size * .25 : size / 8);

        using (var output = new BinaryWriter(File.Create(path)))
        {
            output.Write(valid ? left : 0);
            output.Write(valid ? top : 0);
            output.Write(valid ? tileWidth : 0);
            output.Write(valid ? tileHeight : 0);
            if (valid)
                for (int y = top; y < bottom; y++)
                    output.Write(pixels, y * stride + left * 4, tileWidth * 4);
        }
    }

    private static void SaveFrame(Emote emote, string path, int width, int height)
    {
        File.WriteAllBytes(path, emote.RenderToBuffer(width, height));
    }
}
