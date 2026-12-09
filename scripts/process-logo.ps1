$ErrorActionPreference = 'Stop'

$sourcePath = Join-Path $PSScriptRoot "..\logo-option-6.png"
$outDir = Join-Path $PSScriptRoot "..\public\assets"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$csharp = @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;

public class LogoProcessorV2 {
    private static bool IsNearWhite(byte r, byte g, byte b) {
        int max = Math.Max(r, Math.Max(g, b));
        int min = Math.Min(r, Math.Min(g, b));
        return (min >= 224 && (max - min) <= 24) || (r >= 240 && g >= 238 && b >= 225);
    }

    public static void Process(string srcPath, string outDir) {
        using (Bitmap srcOrig = new Bitmap(srcPath)) {
            int w = srcOrig.Width;
            int h = srcOrig.Height;
            Bitmap src = new Bitmap(w, h, PixelFormat.Format32bppArgb);
            using (Graphics g = Graphics.FromImage(src)) {
                g.DrawImage(srcOrig, 0, 0, w, h);
            }

            Rectangle rect = new Rectangle(0, 0, w, h);
            BitmapData data = src.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            byte[] buf = new byte[w * h * 4];
            Marshal.Copy(data.Scan0, buf, 0, buf.Length);
            src.UnlockBits(data);

            // Step 1: Clean stray horizontal bar artifact below the emblem (~0.648h..0.682h)
            int artY1 = (int)(h * 0.648);
            int artY2 = (int)(h * 0.682);
            for (int y = artY1; y <= artY2; y++) {
                for (int x = 0; x < w; x++) {
                    bool isLeafTip = (y < (int)(h * 0.658)) && (x > (int)(w * 0.45) && x < (int)(w * 0.54));
                    if (!isLeafTip) {
                        int idx = (y * w + x) * 4;
                        buf[idx + 0] = 255;
                        buf[idx + 1] = 255;
                        buf[idx + 2] = 255;
                        buf[idx + 3] = 255;
                    }
                }
            }

            // Step 2: Detect exact bounding geometry of the circular emblem arc (excluding soundwaves on far right x > 0.70w)
            int emMinX = w, emMinY = h, emMaxY = 0;
            int emSearchMaxY = (int)(h * 0.662);
            int emSearchMaxX = (int)(w * 0.695);
            for (int y = 0; y < emSearchMaxY; y++) {
                for (int x = 0; x < emSearchMaxX; x++) {
                    int idx = (y * w + x) * 4;
                    if (!IsNearWhite(buf[idx + 2], buf[idx + 1], buf[idx + 0])) {
                        if (x < emMinX) emMinX = x;
                        if (y < emMinY) emMinY = y;
                        if (y > emMaxY) emMaxY = y;
                    }
                }
            }

            double radius = (emMaxY - emMinY) / 2.0;
            double centerX = emMinX + radius;
            double centerY = emMinY + radius;
            double innerMedallionR = radius - 3.5;

            byte[] darkBuf = new byte[w * h * 4];
            byte[] lightBuf = new byte[w * h * 4];

            int wordmarkTopY = (int)(h * 0.68);
            int taglineTopY = (int)(h * 0.84);
            int aiSplitX = (int)(w * 0.665);

            for (int y = 0; y < h; y++) {
                for (int x = 0; x < w; x++) {
                    int idx = (y * w + x) * 4;
                    byte b = buf[idx + 0];
                    byte g = buf[idx + 1];
                    byte r = buf[idx + 2];

                    double dx = x - centerX;
                    double dy = y - centerY;
                    double dist = Math.Sqrt(dx * dx + dy * dy);
                    bool insideMedallion = (y < wordmarkTopY) && (dist <= innerMedallionR);

                    bool whitePx = IsNearWhite(r, g, b);

                    if (whitePx && !insideMedallion) {
                        // Exterior background & letter counters -> 100% transparent
                        darkBuf[idx + 3] = 0;
                        lightBuf[idx + 3] = 0;
                        continue;
                    }

                    // Smooth anti-aliased alpha unmixing for exterior foreground strokes
                    double minC = Math.Min(r, Math.Min(g, b)) / 255.0;
                    double fgAlpha = Math.Max(0.0, Math.Min(1.0, (1.0 - minC) * 1.48));

                    if (!insideMedallion) {
                        if (fgAlpha < 0.06) {
                            darkBuf[idx + 3] = 0;
                            lightBuf[idx + 3] = 0;
                            continue;
                        }
                        double uR = Math.Max(0, Math.Min(255, (r - (1.0 - fgAlpha) * 255.0) / fgAlpha));
                        double uG = Math.Max(0, Math.Min(255, (g - (1.0 - fgAlpha) * 255.0) / fgAlpha));
                        double uB = Math.Max(0, Math.Min(255, (b - (1.0 - fgAlpha) * 255.0) / fgAlpha));
                        byte outA = (byte)Math.Round(fgAlpha * 255.0);

                        // Light mode exterior foreground (wordmark, tagline, soundwaves, outer rim)
                        lightBuf[idx + 0] = (byte)uB;
                        lightBuf[idx + 1] = (byte)uG;
                        lightBuf[idx + 2] = (byte)uR;
                        lightBuf[idx + 3] = outA;

                        // Dark mode exterior foreground recolored to Farmer AI Botanical Intelligence tokens
                        double dR = uR, dG = uG, dB = uB;
                        if (y >= wordmarkTopY && y < taglineTopY) {
                            if (x < aiSplitX) {
                                // "Farmer" -> Botanical Cream (#E0E4D6)
                                dR = 224; dG = 228; dB = 214;
                            } else {
                                // "AI" -> Luminous Leaf (#96D959)
                                dR = 150; dG = 217; dB = 89;
                            }
                        } else if (y >= taglineTopY) {
                            // "SPEAK. SHOW. GROW." -> Sage Leaf (#B2D094)
                            dR = 178; dG = 208; dB = 148;
                        } else if (x > (int)(w * 0.69)) {
                            // Voice soundwaves )) -> Luminous Leaf (#96D959 -> #C2EE94)
                            dR = Math.Min(255, uR * 0.7 + 90);
                            dG = Math.Min(255, uG * 0.7 + 115);
                            dB = Math.Min(255, uB * 0.6 + 45);
                        } else {
                            // Outer circular ring edge
                            dR = Math.Min(255, uR + 30);
                            dG = Math.Min(255, uG + 50);
                            dB = Math.Min(255, uB + 22);
                        }

                        darkBuf[idx + 0] = (byte)Math.Max(0, Math.Min(255, (int)Math.Round(dB)));
                        darkBuf[idx + 1] = (byte)Math.Max(0, Math.Min(255, (int)Math.Round(dG)));
                        darkBuf[idx + 2] = (byte)Math.Max(0, Math.Min(255, (int)Math.Round(dR)));
                        darkBuf[idx + 3] = outA;
                    } else {
                        // Inside the circular botanical medallion:
                        // Smooth radial botanical sage-ivory backdrop (#EBF1E1 center -> #D4E4C0 edge)
                        // so farmer face, ear, neck, barn, fields & AI circuit tree have unified natural contrast!
                        double normD = dist / innerMedallionR;
                        double bgR = 236 - 22 * (normD * normD);
                        double bgG = 243 - 15 * (normD * normD);
                        double bgB = 226 - 30 * (normD * normD);

                        // Soft 2.5px anti-aliased edge at medallion boundary + subtle botanical rim
                        double edgeDist = innerMedallionR - dist;
                        double medAlpha = edgeDist < 2.2 ? Math.Max(0.0, Math.Min(1.0, edgeDist / 2.2)) : 1.0;

                        // Subtle sage rim accent on the open right arc so medallion feels complete
                        if (edgeDist < 4.0 && fgAlpha < 0.25) {
                            double rimMix = (4.0 - edgeDist) / 4.0 * 0.45;
                            bgR = bgR * (1 - rimMix) + 120 * rimMix;
                            bgG = bgG * (1 - rimMix) + 184 * rimMix;
                            bgB = bgB * (1 - rimMix) + 60 * rimMix;
                        }

                        // Blend original artwork over botanical sage-ivory medallion (replace white component with bg)
                        double whiteness = Math.Min(r, Math.Min(g, b)) / 255.0;
                        double dR = (r - whiteness * 255.0) + whiteness * bgR;
                        double dG = (g - whiteness * 255.0) + whiteness * bgG;
                        double dB = (b - whiteness * 255.0) + whiteness * bgB;

                        byte medOutA = (byte)Math.Round(Math.Max(medAlpha, fgAlpha) * 255.0);

                        darkBuf[idx + 0] = (byte)Math.Max(0, Math.Min(255, (int)Math.Round(dB)));
                        darkBuf[idx + 1] = (byte)Math.Max(0, Math.Min(255, (int)Math.Round(dG)));
                        darkBuf[idx + 2] = (byte)Math.Max(0, Math.Min(255, (int)Math.Round(dR)));
                        darkBuf[idx + 3] = medOutA;

                        // Light mode medallion uses crisp light botanical surface (#F7FBEC)
                        double lR = (r - whiteness * 255.0) + whiteness * 247.0;
                        double lG = (g - whiteness * 255.0) + whiteness * 251.0;
                        double lB = (b - whiteness * 255.0) + whiteness * 236.0;
                        lightBuf[idx + 0] = (byte)Math.Max(0, Math.Min(255, (int)Math.Round(lB)));
                        lightBuf[idx + 1] = (byte)Math.Max(0, Math.Min(255, (int)Math.Round(lG)));
                        lightBuf[idx + 2] = (byte)Math.Max(0, Math.Min(255, (int)Math.Round(lR)));
                        lightBuf[idx + 3] = medOutA;
                    }
                }
            }

            SaveTrimmed(darkBuf, w, h, 0, h, System.IO.Path.Combine(outDir, "logo-full-dark.png"), 14);
            SaveTrimmed(lightBuf, w, h, 0, h, System.IO.Path.Combine(outDir, "logo-full-light.png"), 14);
            SaveTrimmed(darkBuf, w, h, 0, (int)(h * 0.665), System.IO.Path.Combine(outDir, "logo-emblem-dark.png"), 8);
            SaveTrimmed(lightBuf, w, h, 0, (int)(h * 0.665), System.IO.Path.Combine(outDir, "logo-emblem-light.png"), 8);
            SaveSquareIcon(darkBuf, w, h, 0, (int)(h * 0.665), System.IO.Path.Combine(outDir, "favicon.png"), 128);
            src.Dispose();
        }
    }

    private static Rectangle FindBounds(byte[] buf, int w, int yMin, int yMax) {
        int minX = w, minY = yMax, maxX = 0, maxY = yMin;
        for (int y = yMin; y < yMax; y++) {
            for (int x = 0; x < w; x++) {
                if (buf[(y * w + x) * 4 + 3] > 12) {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }
        if (maxX < minX) return new Rectangle(0, 0, w, yMax - yMin);
        return new Rectangle(minX, minY, maxX - minX + 1, maxY - minY + 1);
    }

    private static Bitmap BufferToBitmap(byte[] buf, int w, int h) {
        Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb);
        BitmapData bd = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
        Marshal.Copy(buf, 0, bd.Scan0, buf.Length);
        bmp.UnlockBits(bd);
        return bmp;
    }

    private static void SaveTrimmed(byte[] buf, int w, int h, int yMin, int yMax, string outPath, int pad) {
        Rectangle b = FindBounds(buf, w, yMin, yMax);
        using (Bitmap full = BufferToBitmap(buf, w, h))
        using (Bitmap cropped = new Bitmap(b.Width + pad * 2, b.Height + pad * 2, PixelFormat.Format32bppArgb)) {
            using (Graphics g = Graphics.FromImage(cropped)) {
                g.Clear(Color.Transparent);
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.SmoothingMode = SmoothingMode.HighQuality;
                g.DrawImage(full, new Rectangle(pad, pad, b.Width, b.Height), b, GraphicsUnit.Pixel);
            }
            cropped.Save(outPath, ImageFormat.Png);
        }
    }

    private static void SaveSquareIcon(byte[] buf, int w, int h, int yMin, int yMax, string outPath, int size) {
        Rectangle b = FindBounds(buf, w, yMin, yMax);
        int side = Math.Max(b.Width, b.Height);
        using (Bitmap full = BufferToBitmap(buf, w, h))
        using (Bitmap icon = new Bitmap(size, size, PixelFormat.Format32bppArgb)) {
            using (Graphics g = Graphics.FromImage(icon)) {
                g.Clear(Color.Transparent);
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.SmoothingMode = SmoothingMode.HighQuality;
                float scale = (size - 8f) / side;
                float dw = b.Width * scale;
                float dh = b.Height * scale;
                float dx = (size - dw) / 2f;
                float dy = (size - dh) / 2f;
                g.DrawImage(full, new RectangleF(dx, dy, dw, dh), b, GraphicsUnit.Pixel);
            }
            icon.Save(outPath, ImageFormat.Png);
        }
    }
}
"@

Add-Type -TypeDefinition $csharp -ReferencedAssemblies System.Drawing
[LogoProcessorV2]::Process((Resolve-Path $sourcePath).Path, (Resolve-Path $outDir).Path)
Write-Output "Regenerated cohesive botanical medallion logo assets."
