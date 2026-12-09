@rem Minimal Gradle wrapper launcher. The CI workflow replaces this file.
@echo off
setlocal
set DIRNAME=%~dp0
if "%JAVA_HOME%"=="" (set JAVACMD=java.exe) else (set JAVACMD=%JAVA_HOME%\bin\java.exe)
"%JAVACMD%" -Dorg.gradle.appname=gradlew -classpath "%DIRNAME%gradle\wrapper\gradle-wrapper.jar" org.gradle.wrapper.GradleWrapperMain %*
endlocal
