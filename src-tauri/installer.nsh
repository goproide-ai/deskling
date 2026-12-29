; 앱을 지울 때 바탕화면 테마를 켜기 전으로 되돌린다. 새 판을 덮어 설치할 때는 그대로 둔다
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    ExecWait '"$INSTDIR\Deskling.exe" --reset-theme'
  ${EndIf}
!macroend

; 설치가 끝나면 다음을 누르지 않아도 바로 실행과 바로가기를 고르는 화면으로 넘어간다
!macro NSIS_HOOK_POSTINSTALL
  SetAutoClose true
!macroend
