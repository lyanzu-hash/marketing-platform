"""Offline tests. Only temporary files and synthetic video/voice are used."""
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import runtime
import soundtrack
import video_series


class Tests(unittest.TestCase):
    def test_order(self):
        for n in range(4,91):
            parts=video_series.segments(n)
            self.assertEqual(sum(parts),n)
            self.assertTrue(all(4<=x<=15 for x in parts))
        with self.assertRaises(ValueError):
            video_series.project(dict(duration=30, project=dict(parts=[15,15])))
        with self.assertRaises(ValueError):
            soundtrack.validate(dict(track='../',voice='marin',line='',voiceVol=80,musicVol=55,scene=False))
        with self.assertRaises(ValueError):
            soundtrack.validate(dict(track='warm',voice='marin',line='示例',voiceVol=80,musicVol=55,scene=False))

    def test_native(self):
        line='这只猫碗方便清洗，宽口设计吃饭更自在。'
        audio=dict(track='warm',voice='marin',line=line,voiceVol=80,musicVol=55,scene=False,voiceConsent=True)
        with self.assertRaises(ValueError):
            soundtrack.native(audio,4)
        p=soundtrack.native(audio,30)
        r=dict(duration=30,project=dict(parts=[15,15]),audio=p,prompt='介绍猫碗'+line)
        prompts=[soundtrack.prompt(r,i) for i in range(2)]
        self.assertTrue(soundtrack.requested(p))
        self.assertNotIn(line,''.join(prompts))
        self.assertEqual(''.join(soundtrack.segment_lines(line,[15,15])),line)
        self.assertIn('女声',prompts[0])
        self.assertNotIn('宽口设计',prompts[0])
        self.assertIn('宽口设计',prompts[1])
        self.assertFalse(soundtrack.requested(dict(p,line='',track='off')))

    def test_render(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td)
            with patch.object(runtime,'TRIAL_DATA',root,create=True):
                import server as a
            calls=[]
            def call(kind,p):
                calls.append(kind)
                if kind=='speech':return voice.read_bytes()
                p['on_ticket']('mock-ticket')
                return part.read_bytes()
            bridge=SimpleNamespace(ready=lambda kind:True,call=call)
            with patch.multiple(a,DATA_ROOT=root,STORE=root/'generated',DB=root/'orders.sqlite',JOBS={},BRIDGE=bridge):
                a.restore_jobs()
                part=root/'part.mp4'
                voice=root/'voice.wav'
                a.ff(['-f','lavfi','-i','color=c=blue:s=432x256:r=25:d=8','-threads','1',part])
                a.ff(['-f','lavfi','-i','sine=frequency=400:duration=2',voice])
                plan=dict(track='warm',voice='marin',line='测试',voiceVol=80,musicVol=55,scene=False,voiceConsent=True)
                project=video_series.project(dict(duration=16,project=dict(parts=[8,8],confirmed=True)))
                j=dict(id='test',kind='cm_clip',owner='a',status='queued',output={},request=dict(duration=16,ratio='16:9',prompt='演示',sound=False,request_id='example123',audio=soundtrack.validate(plan),project=project))
                a.JOBS['test']=j
                a.run_job(j)
                self.assertEqual(j['status'],'completed',j)
                self.assertEqual(calls,['video','video','speech'])
                output=a.file(j,'soundtrack.mp4')
                self.assertTrue(any(s['codec_type']=='audio' for s in a.probe(output)['streams']))
                self.assertAlmostEqual(a.wav_length(output),16,delta=.15)
                original=a.file(j,'video.mp4').read_bytes()
                with self.assertRaises(ValueError):
                    soundtrack.action(a,'b',dict(request_id='example123',audio=plan))
                soundtrack.action(a,'a',dict(request_id='example123',audio=dict(plan,musicVol=33)))
                self.assertEqual(calls,['video','video','speech'])
                saved=output.read_bytes()
                output.unlink()
                first=dict(j,output=dict(native_audio=True))
                with patch.object(soundtrack,'speech',side_effect=ValueError('模拟配音失败')):
                    with self.assertRaisesRegex(ValueError,'已保留原片'):
                        soundtrack.render(a,first,soundtrack.validate(plan),editing=True)
                self.assertFalse(output.exists())
                self.assertEqual(first['output'],dict(native_audio=True))
                output.write_bytes(saved)
                prior=j['output'].copy()
                with patch.object(soundtrack,'speech',side_effect=ValueError('模拟语音失败')):
                    with self.assertRaisesRegex(ValueError,'已保留'):
                        soundtrack.action(a,'a',dict(request_id='example123',audio=dict(plan,line='改稿')))
                self.assertEqual(output.read_bytes(),saved)
                self.assertEqual(j['output'],prior)
                soundtrack.action(a,'a',dict(request_id='example123',audio=dict(plan,track='off',line='')))
                self.assertFalse(any(s['codec_type']=='audio' for s in a.probe(output)['streams']))
                self.assertEqual(original,a.file(j,'video.mp4').read_bytes())
                j.update(status='failed',completed_parts=1,started_part=1)
                self.assertFalse(a.cm_can_resume(j))
                j.update(started_part=0,status='running')
                a.checkpoint(j)
                a.JOBS.clear()
                a.restore_jobs()
                j=a.JOBS['test']
                self.assertEqual(j['status'],'failed')
                j['request'].update(sound=True)
                self.assertTrue(a.cm_can_resume(j))
                j['request'].update(audio=soundtrack.native(plan,16),sound=True)
                a.file(j,'part1.mp4').unlink()
                calls.clear()
                a.run_job(j)
                self.assertEqual(j['status'],'completed')
                self.assertEqual(calls,['video'])
                self.assertIn('未返回音轨',j['output']['sound_notice'])


if __name__=='__main__':unittest.main()
