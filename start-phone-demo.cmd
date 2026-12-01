@echo off
rem Shows the phone version of the demo (offline, on this computer or tablet): starts the demo and opens the phone page.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-demo.ps1" -Page /phone.html
pause
