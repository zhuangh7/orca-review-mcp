$ErrorActionPreference="Stop"
[Console]::InputEncoding=[Text.Encoding]::UTF8
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Speech
$v=[Console]::In.ReadToEnd() | ConvertFrom-Json

if ($v.action -eq "speak") {
 $s=New-Object System.Speech.Synthesis.SpeechSynthesizer
 try {
  $s.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::NotSet,[System.Speech.Synthesis.VoiceAge]::NotSet,0,[cultureinfo]"zh-CN")
  $s.Rate=1
  if ($v.wav) { $s.SetOutputToWaveFile($v.wav) } else { $s.SetOutputToDefaultAudioDevice() }
  $s.Speak([string]$v.text)
 } finally { $s.Dispose() }
 exit
}
$e=New-Object System.Speech.Recognition.SpeechRecognitionEngine([cultureinfo]"zh-CN")
try {
 $cmd=New-Object System.Speech.Recognition.Choices
 $cmd.Add([string[]]@("下一个文件","上一个文件","下一处变更","上一处变更","下一段","上一段","返回上一处","解释这段代码","这里有什么风险","停止语音","结束语音","再读一遍","查看定义","查看调用关系","只看上游","只看下游","且看上游","且看下游","只看上游依赖","只看下游依赖","查看上游","查看下游","显示全部节点","打开时序图","打开关系图","画出调用关系","为什么需要这一步","画出数据流","外出数据流","外出调用关系","外出异常分支","画出异常分支","看看跨流等待","等待端在等谁","谁在发布信号","双核怎么汇合","跨流等待怎么实现","下一个节点","上一个节点","收起时序图","显示双核汇合","等待数量怎么算","先从第一个需求开始看","这个文件有哪些改动","下一个需求","下一步","上一步","这个条件为什么要改","这个新增属性有什么用","我们先看第一个文件","第二个需求","第三个需求","带我看这段代码的调用方","跳到这个函数的定义","带我看这个文件的第一个函数","这段代码有什么问题","看下一处修改","第一处变更","带我看这个文件的最后一个函数"))
 $g=New-Object System.Speech.Recognition.GrammarBuilder
 $g.Culture=[cultureinfo]"zh-CN"
 $g.Append($cmd)
 $e.LoadGrammar((New-Object System.Speech.Recognition.Grammar($g)))
 $nums=New-Object System.Speech.Recognition.Choices
 $nums.Add([string[]]@("零","一","二","两","三","四","五","六","七","八","九","十","百","千"))
 $g=New-Object System.Speech.Recognition.GrammarBuilder
 $g.Culture=[cultureinfo]"zh-CN"
 $g.Append((New-Object System.Speech.Recognition.Choices(,[string[]]@("跳到第","跳转到第","第","定位到第","跳到"))))
 $g.Append($nums.ToGrammarBuilder(),1,9)
 $g.Append((New-Object System.Speech.Recognition.Choices(,[string[]]@("行","个文件"))))
 $e.LoadGrammar((New-Object System.Speech.Recognition.Grammar($g)))
 $dict=New-Object System.Speech.Recognition.DictationGrammar
 $dict.Weight=0.75
 $e.LoadGrammar($dict)
 $e.EndSilenceTimeout=[timespan]::FromMilliseconds(850)
 $e.EndSilenceTimeoutAmbiguous=[timespan]::FromMilliseconds(1250)
 if ($v.pcm) {
  $bytes=[Convert]::FromBase64String($v.pcm)
  $memory=[IO.MemoryStream]::new($bytes)
  $fmt=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
  $e.SetInputToAudioStream($memory,$fmt)
 } elseif ($v.wav) { $e.SetInputToWaveFile($v.wav) } else { $e.SetInputToDefaultAudioDevice() }
 $a=$e.Recognize([timespan]::FromSeconds(10))
 if ($a) { [pscustomobject]@{text=($a.Text -replace '^且看([上下]游)$','只看$1' -replace '^外出(数据流|调用关系|异常分支)$','画出$1');score=$a.Confidence;dictated=($a.Grammar -is [System.Speech.Recognition.DictationGrammar])} | ConvertTo-Json -Compress }
} finally { $e.Dispose() }
