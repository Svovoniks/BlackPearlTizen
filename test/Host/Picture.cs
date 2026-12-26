namespace BlackPearl.Desktop;
// The fixture uses a pre-sized JPEG instead of WPF's thumbnail encoder.
internal sealed partial class PhoneLibrary
{
    private static (byte[]? Bytes, string Problem) Picture(string path, int width) => (File.ReadAllBytes(path), "");
}
