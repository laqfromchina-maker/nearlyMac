@{
    WebView = @{
        Base = 'https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/43207df9-e138-4c66-b6d4-73b5f82d6702'
        Name = 'MicrosoftEdgeWebView2RuntimeInstallerX64.exe'
        Hash = '00E9D4B9A1FC262393234092F4AA5EC565479CAED2801D2DF01634A7429674EB'
        Signer = 'Microsoft Corporation'
    }
    AppInstaller = @{
        Base = 'https://github.com/microsoft/winget-cli/releases/download/v1.30.320'
        Name = 'Microsoft.DesktopAppInstaller_8wekyb3d8bbwe.msixbundle'
        Hash = 'B2E5161A4E767B18965712A709DDB1B9C01E277A315DEB0E125637FA2E627A3C'
        Signer = 'Microsoft Corporation'
    }
    Frameworks = @{
        Base = 'https://github.com/microsoft/winget-cli/releases/download/v1.30.320'
        Name = 'DesktopAppInstaller_Dependencies.zip'
        Hash = '30201A7A84D2204EC2F22729794F86F726CDE5C6F33437D1E54A2BC113B500A0'
        X64 = @{
            'Microsoft.VCLibs.140.00_14.0.33519.0_x64.appx' = '9C17B521F9D690A1F504DA5108ED6EEC5669EB3A8FD1331EEF43E40D84E74283'
            'Microsoft.VCLibs.140.00.UWPDesktop_14.0.33728.0_x64.appx' = '077A3D1A5D0622BD3004DCA85F5E192D6E98EC79B83D4AA06766759EA6C09C3D'
            'Microsoft.WindowsAppRuntime.1.8_8000.616.304.0_x64.appx' = 'A31595CC4B5AEBC18466EC24E8D4B566FE0FCAFB52D833B6D139B8691D0E5177'
        }
    }
    PowerShell = @{
        Base = 'https://github.com/PowerShell/PowerShell/releases/download/v7.6.11'
        Name = 'PowerShell-7.6.11-win-x64.zip'
        Hash = '6BE9B24D7675E053209E4C7A388F01524D95C8EB083523B45EE40523D91A463A'
    }
    Seven = @{
        Base = 'https://github.com/ip7z/7zip/releases/download/26.06'
        Name = '7z2606-x64.exe'
        Hash = '9B697F65ECC2D9B0152F5EE96D72DDE522A7827690349D9307935DACF40F42EC'
    }
    SevenSource = @{
        Base = 'https://github.com/ip7z/7zip/releases/download/26.06'
        Name = '7z2606-src.7z'
        Hash = 'E0364D39E8208557D939472C9A12D02ED1C12F45CA402E3B408BCAA63B36DD93'
    }
    Scion = @{
        Base = 'https://github.com/inigo99/scion/releases/download/v0.2.0'
        Name = 'scion-0.2.0-windows-x64.zip'
        Hash = '8E74FCE35E3A76F7F9C9D8CEC28CBC72E6C99333478806DFDE55D14B95FB6039'
    }
    Compiler = @{
        Base = 'https://github.com/jrsoftware/issrc/releases/download/is-7_1_1'
        Name = 'innosetup-7.1.1-x64.exe'
        Hash = '8A5A6711C3766A6E5FB74F280BA0E3551E719CE94538D901FDBD1F8F9920B3F0'
        Signer = 'Pyrsys B.V.'
    }
}
