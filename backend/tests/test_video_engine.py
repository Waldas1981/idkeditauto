import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import video_engine


class VideoEngineTests(unittest.TestCase):
    def test_probe_extracts_video_metadata(self):
        payload = '{"format":{"duration":"14.5","size":"2000"},"streams":[{"codec_type":"video","width":1280,"height":720,"avg_frame_rate":"30000/1001","codec_name":"h264"},{"codec_type":"audio","codec_name":"aac"}]}'
        with (
            patch.object(video_engine, "binary", return_value="ffprobe"),
            patch.object(
                video_engine, "run", return_value=subprocess.CompletedProcess([], 0, payload, "")
            ),
        ):
            result = video_engine.probe(Path("sample.mp4"))
        self.assertEqual(result["duration"], 14.5)
        self.assertEqual((result["width"], result["height"]), (1280, 720))
        self.assertEqual(result["fps"], 29.97)
        self.assertTrue(result["has_audio"])

    def test_analysis_uses_scene_and_silence_signals(self):
        def fake_run(args, timeout=180):
            if "select='gt(scene,0.32)'" in " ".join(args):
                return subprocess.CompletedProcess(
                    args, 0, "", "pts_time:4.0\npts_time:9.0\npts_time:15.0\n"
                )
            return subprocess.CompletedProcess(
                args,
                0,
                "",
                "silence_start: 1.0\nsilence_end: 2.0\nsilence_start: 18.0\nsilence_end: 20.0\n",
            )

        with (
            patch.object(video_engine, "binary", return_value="ffmpeg"),
            patch.object(video_engine, "run", side_effect=fake_run),
        ):
            result = video_engine.analyze(
                Path("sample.mp4"), {"duration": 25, "has_audio": True}, 0.4
            )
        self.assertEqual(result["scene_changes"], [4.0, 9.0, 15.0])
        self.assertEqual(len(result["silences"]), 2)
        self.assertTrue(result["highlights"])
        self.assertTrue(
            all("reason" in item and 0 <= item["score"] <= 1 for item in result["highlights"])
        )
        self.assertIn("do not understand", result["note"])

    def test_render_builds_h264_concat_and_safely_bounds_clips(self):
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp) / "result.mp4"

            def fake_run(args, timeout=180):
                out.write_bytes(b"mock mp4")
                return subprocess.CompletedProcess(args, 0, "", "")

            with (
                patch.object(video_engine, "binary", return_value="ffmpeg"),
                patch.object(video_engine, "run", side_effect=fake_run) as mocked_run,
                patch.object(
                    video_engine,
                    "probe",
                    return_value={"duration": 20, "width": 1920, "height": 1080, "has_audio": True},
                ),
            ):
                info = video_engine.render(
                    Path("source.mp4"),
                    out,
                    [{"start": 2, "end": 6}, {"start": 18, "end": 24}],
                    "9:16",
                    "720p",
                    30,
                )
            self.assertEqual(info["clips"], 2)
            self.assertEqual((info["width"], info["height"]), (720, 1280))
            command = mocked_run.call_args.args[0]
            self.assertIn("libx264", command)
            self.assertIn("concat=n=2:v=1:a=1", command[command.index("-filter_complex") + 1])
            self.assertTrue(out.exists())

    def test_invalid_render_settings_fail_before_ffmpeg(self):
        with patch.object(video_engine, "probe", return_value={"duration": 10, "has_audio": False}):
            with self.assertRaises(ValueError):
                video_engine.render(
                    Path("source.mp4"), Path("out.mp4"), [{"start": 1, "end": 4}], "3:2", "1080p"
                )


if __name__ == "__main__":
    unittest.main()
