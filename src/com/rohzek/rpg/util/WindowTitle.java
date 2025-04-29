package com.rohzek.rpg.util;

import com.sun.jna.Library;
import com.sun.jna.Platform;

public class WindowTitle
{
	public static void Set(String title)
	{
		WindowTitle.CLibrary.INSTANCE.SetConsoleTitleA(title);
	}

	public interface CLibrary extends Library
	{
		@SuppressWarnings("deprecation")
		WindowTitle.CLibrary INSTANCE = (WindowTitle.CLibrary) com.sun.jna.Native.loadLibrary(Platform.isWindows() ? "kernel32" : "c", WindowTitle.CLibrary.class);

		boolean SetConsoleTitleA(String var1);
	}
}
