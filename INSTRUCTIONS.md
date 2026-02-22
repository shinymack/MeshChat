# MeshChat: Development Instructions

Follow these steps to develop directly on your Android phone with Hot Reload.

## 1. Prerequisites (Every Time)
Open a terminal in the project root:
```bash
cd /home/shinymack/projects/meshchat/MeshChat
```

**Set up the Java Environment (Vital for Building):**
Run this command *every time* you open a new terminal, or add it to your `.bashrc`.
```bash
export JAVA_HOME=$HOME/java/jdk-17.0.2
export PATH=$JAVA_HOME/bin:$PATH
```

## 2. Connect Your Phone
1.  Plug in your phone via USB.
2.  Enable **USB Debugging** in Developer Options.
3.  Verify connection:
    ```bash
    adb devices
    ```
    *(You should see a device ID like `a47be8d4 device`)*.

## 3. Start the Development Server (Metro)
This server bundles your JavaScript code and sends it to your phone.
Open a terminal and run:
```bash
npm start
```
*(Keep this terminal open)*

## 4. Install/Run the App
Open a **second terminal**, set the Java environment again (Step 1), and run:
```bash
npx react-native run-android
```

**Note:** If your phone asks "Install via USB?", tap **Install** immediately.

## 5. Helpful Commands

**View Device Logs (Debugging):**
```bash
npx react-native log-android
```

**Reverse Ports (If app can't connect to Metro):**
```bash
adb reverse tcp:8081 tcp:8081
```
